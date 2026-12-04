import pytest

from triage.rules import classify_with_rules


@pytest.mark.parametrize(
    ("text", "category", "urgency"),
    [
        ("A descarga do AUTOCLISMO avariou.", "plumbing", "normal"),
        ("A tomada partida pode esperar pela manutenção.", "electrical", "low"),
        ("O ELEVdor está com a porta empenada.", "lift", "normal"),
        ("Há lixo na sala de condomínio.", "cleaning", "normal"),
        ("A viga fissurada apresenta risco de queda.", "structural", "high"),
        ("O trinco da sala comum partiu.", "other", "normal"),
        ("O tubo de água rebentou; o piso está sem água.", "plumbing", "high"),
        ("A luz da entrada não acende.", "electrical", "normal"),
        ("As luzes da entrada não acendem.", "electrical", "normal"),
        ("Não é urgente, a lâmpada fundiu.", "electrical", "normal"),
        ("Sem luz na escada do prédio.", "electrical", "normal"),
        ("Não há luz na garagem desde ontem.", "electrical", "normal"),
        ("Sem corrente no hall principal.", "electrical", "normal"),
        ("Não há eletricidade no bloco.", "electrical", "normal"),
        ("Cheira a gás na cozinha comum.", "other", "critical"),
        ("Não funciona o elevador.", "lift", "normal"),
        ("Não fecha a torneira do jardim.", "plumbing", "normal"),
        ("Não acende a iluminação da escada.", "electrical", "normal"),
    ],
)
def test_known_reports_get_versioned_rules_suggestions(text, category, urgency):
    result = classify_with_rules(text)
    assert result is not None
    assert (result.category, result.urgency) == (category, urgency)
    assert result.origin == "rules"
    assert result.rules_version == "rules-v1"
    assert result.failure_code is None
    assert 0 < len(result.rationale) <= 240


@pytest.mark.parametrize(
    "text",
    [
        "Há um barulho estranho.",
        "A torneira pinga e o elevador parou.",
        "Não há fuga de água.",
        "Não há uma fuga de água.",
        "Não há cheiro a gás no corredor.",
    ],
)
def test_unclear_or_negated_categories_stay_in_manual_triage(text):
    assert classify_with_rules(text) is None


@pytest.mark.parametrize(
    "text",
    [
        "Não há fumo nem chamas junto à tomada.",
        "Fumo não foi observado; o interruptor ficou solto.",
        "Há uma torneira com fuga. Não vimos fumo, mas a água está a alastrar.",
        "A lâmpada fundiu e não há cheiro a gás.",
    ],
)
def test_negated_hazards_do_not_become_critical(text):
    result = classify_with_rules(text)
    assert result is not None
    assert result.urgency in {"normal", "high"}


def test_clear_immediate_hazard_is_a_suggestion_for_review():
    result = classify_with_rules("Não há fumo no piso, mas uma pessoa está presa no elevador.")
    assert result is not None
    assert result.urgency == "critical"
    assert result.needs_review is True


def test_incomplete_detail_with_clear_category_is_marked_for_review():
    result = classify_with_rules("Não sei quando o disjuntor deixou de funcionar.")
    assert result is not None
    assert result.category == "electrical"
    assert result.needs_review is True


@pytest.mark.parametrize(
    "failure_code", ["timeout", "provider_error", "invalid_output", "quota_exceeded", "budget_exceeded"],
)
def test_provider_failures_use_rules_and_keep_the_failure_code(failure_code):
    text = "A fechadura avariou. Marcador privado de teste."
    result = classify_with_rules(text, provider_failure=failure_code)
    assert result is not None
    assert result.origin == "fallback"
    assert result.failure_code == failure_code
    assert result.rules_version == "rules-v1"
    assert "Marcador privado" not in result.rationale
    assert classify_with_rules(text, provider_failure=failure_code) == result


def test_provider_error_with_unclear_text_stays_in_manual_triage():
    assert classify_with_rules("Qualquer coisa se partiu.", provider_failure="timeout") is None
