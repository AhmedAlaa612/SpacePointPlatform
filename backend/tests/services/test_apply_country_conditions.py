from app.services.apply_form_config import evaluate_condition


def test_country_condition_matches_iso_code_to_display_name():
    condition = {
        "match": "all",
        "rules": [{
            "source": "field",
            "field_key": "country",
            "op": "eq",
            "value": "United Arab Emirates",
        }],
    }

    assert evaluate_condition(
        condition,
        applicant_age=None,
        answers={},
        field_values={"country": "AE"},
    )


def test_country_condition_does_not_match_a_different_country():
    condition = {
        "match": "all",
        "rules": [{
            "source": "field",
            "field_key": "country",
            "op": "eq",
            "value": "United Arab Emirates",
        }],
    }

    assert not evaluate_condition(
        condition,
        applicant_age=None,
        answers={},
        field_values={"country": "US"},
    )
