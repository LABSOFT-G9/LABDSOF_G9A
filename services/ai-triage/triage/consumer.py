"""Separate RabbitMQ process for triage requests."""

from collections.abc import Callable, Mapping
from datetime import UTC, datetime
import json
import logging
import os
from queue import Empty, SimpleQueue
import signal
from threading import Event
from time import monotonic, sleep

import pika
from pika.adapters.thread_safe_connection import Channel, Connection
from pika.exceptions import AMQPError

from triage.classification import with_provider
from triage.events import (
    CONTENT_TYPE,
    EXCHANGE,
    REQUEST_QUEUE,
    SUGGESTION_ROUTING_KEY,
    InvalidEvent,
    read_request,
    suggestion_event,
)
from triage.gemini import configured_provider
from triage.model import TriageRequest, TriageSuggestion
from triage.rules import classify_with_rules


_LOGGER = logging.getLogger(__name__)
_CONFIRM_TIMEOUT = 5
_REQUEUE_DELAY = 2
Classifier = Callable[[TriageRequest], TriageSuggestion | None]


class ConfirmedPublisher:
    """One in-flight publish on a dedicated channel, with ordered returns and confirms."""

    def __init__(self, channel: Channel):
        self.channel = channel
        self._replies: SimpleQueue[bool | None] = SimpleQueue()
        channel.add_on_return_callback(self._on_return)
        channel.confirm_delivery(self._on_confirm)

    def _on_return(self, channel, method, properties, body) -> None:
        self._replies.put(None)

    def _on_confirm(self, frame) -> None:
        self._replies.put(isinstance(frame.method, pika.spec.Basic.Ack))

    def publish(self, event: dict[str, object]) -> bool:
        self.channel.basic_publish(
            EXCHANGE,
            SUGGESTION_ROUTING_KEY,
            json.dumps(event, ensure_ascii=False).encode("utf-8"),
            pika.BasicProperties(
                content_type=CONTENT_TYPE, delivery_mode=2, message_id=str(event["id"]),
            ),
            mandatory=True,
        )
        deadline = monotonic() + _CONFIRM_TIMEOUT
        returned = False
        while True:
            try:
                response = self._replies.get(timeout=max(0, deadline - monotonic()))
            except Empty:
                raise TimeoutError("Triage publish confirmation timed out") from None
            if response is not None:
                return response and not returned
            # RabbitMQ sends Basic.Return before the corresponding publisher confirm.
            returned = True


def process_delivery(
    channel: Channel, method, properties, body: bytes, *,
    classify: Classifier, publish: Callable[[dict[str, object]], bool],
) -> None:
    try:
        if properties.content_type != CONTENT_TYPE:
            raise InvalidEvent("Unexpected content type")
        delivery = read_request(method.routing_key, body)
    except InvalidEvent:
        _LOGGER.warning("Rejected invalid triage event")
        channel.basic_reject(method.delivery_tag, requeue=False)
        return

    request = delivery.request
    try:
        suggestion = classify(request)
    except Exception as error:
        _LOGGER.error("Triage classification failed job_id=%s kind=%s", request.event_id, type(error).__name__)
        sleep(_REQUEUE_DELAY)
        channel.basic_reject(method.delivery_tag, requeue=True)
        return
    if suggestion is None:
        _LOGGER.info("Triage left for manual review job_id=%s", request.event_id)
    elif not publish(suggestion_event(delivery, suggestion, occurred_at=datetime.now(UTC))):
        _LOGGER.warning("Triage publish refused job_id=%s", request.event_id)
        sleep(_REQUEUE_DELAY)
        channel.basic_reject(method.delivery_tag, requeue=True)
        return
    channel.basic_ack(method.delivery_tag)


def rules_only(request: TriageRequest) -> TriageSuggestion | None:
    return classify_with_rules(request.text)


def run_worker(parameters: pika.ConnectionParameters | pika.URLParameters, classify: Classifier, stop: Event) -> None:
    restart = Event()
    with Connection(parameters) as connection:
        inbox = connection.channel()
        publisher = ConfirmedPublisher(connection.channel())
        inbox.basic_qos(prefetch_count=1)
        inbox.add_on_cancel_callback(lambda _frame: restart.set())

        def handle(channel, method, properties, body):
            try:
                process_delivery(channel, method, properties, body, classify=classify, publish=publisher.publish)
            except (AMQPError, TimeoutError):
                # Close both channels. The unacknowledged delivery returns to the broker
                # and the replacement publisher starts with a fresh confirm sequence.
                restart.set()

        inbox.basic_consume(REQUEST_QUEUE, handle, auto_ack=False)
        _LOGGER.info("Triage consumer started")
        while connection.is_open and inbox.is_open and publisher.channel.is_open:
            if stop.wait(0.5) or restart.is_set():
                break
    if not stop.is_set():
        raise RuntimeError("Triage broker connection interrupted")


def broker_parameters(environment: Mapping[str, str]) -> pika.ConnectionParameters | pika.URLParameters:
    if url := environment.get("BMC_AMQP_URL"):
        return pika.URLParameters(url)
    if password := environment.get("BMC_AMQP_PASSWORD"):
        return pika.ConnectionParameters(
            host="rabbitmq", credentials=pika.PlainCredentials("ai-triage", password),
        )
    raise SystemExit("Set BMC_AMQP_URL or BMC_AMQP_PASSWORD to run the triage consumer.")


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    logging.getLogger("pika").setLevel(logging.ERROR)
    stop = Event()

    def stop_worker(_signal, _frame):
        stop.set()

    signal.signal(signal.SIGINT, stop_worker)
    signal.signal(signal.SIGTERM, stop_worker)
    try:
        provider = configured_provider(os.environ)
        run_worker(broker_parameters(os.environ), rules_only if provider is None else with_provider(provider), stop)
    except (AMQPError, TimeoutError, ValueError, RuntimeError) as error:
        _LOGGER.error("Triage worker stopped kind=%s", type(error).__name__)
        raise SystemExit(1) from None


if __name__ == "__main__":
    main()
