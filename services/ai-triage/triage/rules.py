"""Provider-free rules-v1 category and urgency suggestions."""

from dataclasses import dataclass
import re
import unicodedata


RULES_VERSION = "rules-v1"


def _signals(expressions: str) -> re.Pattern[str]:
    return re.compile(r"\b(?:" + expressions + r")\b")


_CATEGORIES = {
    "plumbing": _signals(
        r"torneiras?|canos?|tubos? de agua|fugas? de agua|canalizacao|"
        r"autoclismos?|esgotos?|ralos?|rallus?|caleiras?|condutas? de agua|sem agua"
    ),
    "electrical": _signals(
        r"tomadas?|disjuntores?|disjuntor|interruptor(?:es)?|intorruptor|"
        r"iluminacao|luzes?|cabos? eletricos?|quadro eletrico|"
        r"curto[ -]circuito|contador(?:es)? de eletricidade|choque eletrico"
    ),
    "lift": _signals(
        r"elevador(?:es)?|elevdor|ascensor(?:es)?|ascenssor|plataformas? elevatorias?"
    ),
    "cleaning": _signals(
        r"lixo|sujidade|limpeza do chao|piso sujo|lama|restos de comida|"
        r"cacos de vidro|chao escorregadio|piso escorregadio"
    ),
    "structural": _signals(
        r"fiss+[eu]ras?|rachaduras?|fendas?|rebou?co|betao|vigas?|"
        r"paredes? de contencao|pavimento a ceder"
    ),
    "other": _signals(
        r"cheiro a gas|botijas? de gas|fechaduras?|trincos?|cancela|"
        r"estores?|portas? motorizadas?"
    ),
}

_CRITICAL = _signals(
    r"choque eletrico|chamas?|incendio|fumo|cheiro a gas|"
    r"pessoas? (?:esta |ficou |continua )?pres[ao]s?|alguem pres[ao]|"
    r"poco (?:do elevador )?exposto|"
    r"continua a cair|caiu para a rua|inconsciente"
)
_HIGH = _signals(
    r"inundacao|sem agua|a alastrar|avaria geral|"
    r"risco de queda|bloqueou a (?:entrada|saida)|a fumegar|"
    r"disjuntor desarma repetidamente|piso muito escorregadio"
)
_LOW = _signals(
    r"pode esperar|na proxima ronda|manutencao preventiva|"
    r"reparacao estetica|problema estetico"
)
_CLAUSE = re.compile(r"[.!?;,:\n]+|\b(?:mas|porem|contudo|entretanto)\b")
_NEGATION = {"nao", "sem", "nem", "nenhum", "nenhuma"}
_NEGATED_AFTER = _signals(r"nao (?:se (?:ve|sente)|foi observado|existe)|ausentes?|inexistentes?")
_UNCERTAIN = _signals(r"talvez|nao sei|nao consegui perceber|possivelmente")

_RATIONALES = {
    "plumbing": "O relato contém sinais de uma avaria de canalização.",
    "electrical": "O relato contém sinais de uma avaria elétrica.",
    "lift": "O relato descreve um problema com um elevador.",
    "cleaning": "O relato contém sinais de um problema de limpeza.",
    "structural": "O relato descreve sinais de uma possível anomalia estrutural.",
    "other": "O relato descreve um problema fora das especialidades principais.",
}
_URGENCY_NOTES = {
    "critical": "Há indícios de perigo imediato. Confirme a urgência.",
    "high": "Há indícios de impacto significativo.",
    "low": "O relato indica que o trabalho pode aguardar.",
    "normal": "Confirme a prioridade na triagem.",
}


@dataclass(frozen=True)
class RulesSuggestion:
    category: str
    urgency: str
    rationale: str
    needs_review: bool
    origin: str
    rules_version: str
    failure_code: str | None


def classify_with_rules(
    text: str, *, provider_failure: str | None = None,
) -> RulesSuggestion | None:
    """Return a versioned suggestion, or leave unmatched and ambiguous text for manual review.

    With AI disabled, omit `provider_failure`. After the provider path gives up,
    pass its failure code. Rules do not call the model or produce Issue alerts.
    """
    normalised = unicodedata.normalize("NFKD", text.casefold())
    normalised = "".join(char for char in normalised if not unicodedata.combining(char))
    clauses = _CLAUSE.split(normalised)
    categories = [
        category
        for category, signals in _CATEGORIES.items()
        if _has_signal(signals, clauses, negation_window=3)
    ]
    if len(categories) != 1:
        return None

    category = categories[0]
    urgency = _urgency(clauses)
    return RulesSuggestion(
        category=category,
        urgency=urgency,
        rationale=f"{_RATIONALES[category]} {_URGENCY_NOTES[urgency]}",
        needs_review=urgency == "critical" or bool(_UNCERTAIN.search(normalised)),
        origin="rules" if provider_failure is None else "fallback",
        rules_version=RULES_VERSION,
        failure_code=provider_failure,
    )


def _urgency(clauses: list[str]) -> str:
    for urgency, signals in (("critical", _CRITICAL), ("high", _HIGH), ("low", _LOW)):
        if _has_signal(signals, clauses):
            return urgency
    return "normal"


def _has_signal(pattern: re.Pattern[str], clauses: list[str], *, negation_window: int = 4) -> bool:
    for clause in clauses:
        for match in pattern.finditer(clause):
            before = _UNCERTAIN.sub("", clause[:match.start()]).split()
            after = clause[match.end():].lstrip()
            if _NEGATION.isdisjoint(before[-negation_window:]) and not _NEGATED_AFTER.match(after):
                return True
    return False
