"""Provider-free rules-v1 category and urgency suggestions."""

import re
import unicodedata

from triage.model import TriageSuggestion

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
        r"(?:sem|nao ha) (?:luz|eletricidade|corrente)|"
        r"iluminacao|luz(?:es)?|lampadas?|cabos? eletricos?|quadro eletrico|"
        r"curto[ -]circuito|contador(?:es)? de eletricidade|choque eletrico"
    ),
    "lift": _signals(
        r"elevador(?:es)?|elevdor|ascensor(?:es)?|plataformas? elevatorias?"
    ),
    "cleaning": _signals(
        r"lixo|sujidade|limpeza do chao|piso sujo|lama|restos de comida|"
        r"cacos de vidro|chao escorregadio|piso escorregadio"
    ),
    "structural": _signals(
        r"fiss+[eu]ras?|rachaduras?|fendas?|rebou?co|betao|vigas?"
    ),
    "other": _signals(
        r"chei(?:ro|ra) a gas|botijas? de gas|fechaduras?|trincos?|cancela|"
        r"estores?|portas? motorizadas?"
    ),
}

_CRITICAL = _signals(
    r"choque eletrico|chamas?|incendio|fumo|chei(?:ro|ra) a gas|"
    r"pessoas? (?:esta |ficou |continua )?pres[ao]s?|alguem pres[ao]|"
    r"continua a cair|caiu para a rua"
)
_HIGH = _signals(
    r"inundacao|sem agua|a alastrar|avaria geral|"
    r"risco de queda|bloqueou a (?:entrada|saida)|a fumegar|"
    r"disjuntor desarma repetidamente"
)
_LOW = _signals(
    r"pode esperar|na proxima ronda|manutencao preventiva|"
    r"reparacao estetica|problema estetico"
)
_CLAUSE = re.compile(r"[.!?;,:\n]+|\b(?:mas|porem|contudo|entretanto)\b")
_NEGATION = {"nao", "sem", "nem", "nenhum", "nenhuma"}
_CATEGORY_NEGATION_FILLERS = {"ha", "o", "a", "os", "as", "um", "uma", "uns", "umas"}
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


def classify_with_rules(
    text: str, *, provider_failure: str | None = None,
) -> TriageSuggestion | None:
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
        if _has_signal(signals, clauses, category_signal=True)
    ]
    if len(categories) != 1:
        return None

    category = categories[0]
    urgency = _urgency(clauses)
    return TriageSuggestion(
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


def _is_negated(words: list[str], *, category_signal: bool) -> bool:
    if category_signal:
        # A verb such as "funciona" separates negation from the category noun.
        preceding = next((word for word in reversed(words) if word not in _CATEGORY_NEGATION_FILLERS), "")
        return preceding in _NEGATION
    return not _NEGATION.isdisjoint(words[-4:])


def _has_signal(pattern: re.Pattern[str], clauses: list[str], *, category_signal: bool = False) -> bool:
    for clause in clauses:
        for match in pattern.finditer(clause):
            before = _UNCERTAIN.sub("", clause[:match.start()]).split()
            after = clause[match.end():].lstrip()
            if not _is_negated(before, category_signal=category_signal) and not _NEGATED_AFTER.match(after):
                return True
    return False
