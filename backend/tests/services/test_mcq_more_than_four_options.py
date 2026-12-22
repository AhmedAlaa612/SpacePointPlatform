"""Tests verifying all MCQ quiz schemas and bulk importers accept more than 4 options."""

from __future__ import annotations

import io

import openpyxl

from app.schemas.games_admin import GameQuestionIn, GameQuestionOptionIn
from app.schemas.instructor_assessment import AssessmentQuestionIn, AssessmentQuestionOptionIn
from app.schemas.lms_admin import (
    AdminCheckpointQuizContent,
    AdminQuizOptionIn,
    AdminQuizQuestionIn,
)
from app.schemas.lms_cohort_quiz import CohortQuizQuestionIn, CohortQuizQuestionOptionIn
from app.services.games.importer import parse_game_question_import
from app.services.instructor_assessment.importer import parse_assessment_question_import
from app.services.lms.cohort_quiz_importer import parse_cohort_quiz_question_import
from app.services.sessions.pre_session_quiz_importer import parse_question_import_bytes


def _xlsx_bytes(rows: list[list[object]]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_schemas_accept_six_options():
    letters = "ABCDEF"

    cq = CohortQuizQuestionIn(
        topic="EPS",
        difficulty="Medium",
        time_limit_seconds=20,
        prompt="6-option cohort quiz question",
        options=[CohortQuizQuestionOptionIn(text=l, is_correct=(l == "F")) for l in letters],
    )
    assert len(cq.options) == 6
    assert cq.options[5].is_correct is True

    aq = AssessmentQuestionIn(
        category="Safety",
        prompt="6-option instructor assessment question",
        options=[AssessmentQuestionOptionIn(text=l, is_correct=(l == "E")) for l in letters],
    )
    assert len(aq.options) == 6
    assert aq.options[4].is_correct is True

    gq = GameQuestionIn(
        prompt="6-option live game question",
        options=[GameQuestionOptionIn(text=l, is_correct=(l == "F")) for l in letters],
    )
    assert len(gq.options) == 6
    assert gq.options[5].is_correct is True

    lms_q = AdminQuizQuestionIn(
        prompt="6-option LMS module quiz question",
        options=[AdminQuizOptionIn(text=l, is_correct=(l == "E")) for l in letters],
    )
    assert len(lms_q.options) == 6
    assert lms_q.options[4].is_correct is True

    cp_q = AdminCheckpointQuizContent(
        question_type="mcq",
        prompt="6-option video checkpoint quiz",
        options=[AdminQuizOptionIn(text=l, is_correct=(l == "F")) for l in letters],
    )
    assert cp_q.options is not None and len(cp_q.options) == 6
    assert cp_q.options[5].is_correct is True


def test_cohort_quiz_importer_supports_more_than_four_options():
    xlsx = _xlsx_bytes([
        [
            "Topic", "Difficulty", "Time (sec)", "Question Type", "Question",
            "A", "B", "C", "D", "E", "F", "Correct Answer",
        ],
        [
            "EPS", "Easy", 15, "mcq", "Six option single choice",
            "Opt1", "Opt2", "Opt3", "Opt4", "Opt5", "Opt6", "F",
        ],
        [
            "EPS", "Medium", 20, "multiselect", "Five option multiselect",
            "Opt1", "Opt2", "Opt3", "Opt4", "Opt5", None, "A, C, E",
        ],
        [
            "Feedback", "Easy", 0, "mcq", "Five option opinion",
            "Opt1", "Opt2", "Opt3", "Opt4", "Opt5", None, "None",
        ],
        [
            "EPS", "Easy", 15, "mcq", "Two option question",
            "True", "False", None, None, None, None, "A",
        ],
    ])

    questions, errors = parse_cohort_quiz_question_import(xlsx)

    assert errors == []
    assert len(questions) == 4
    assert len(questions[0].options) == 6
    assert [o.is_correct for o in questions[0].options] == [False, False, False, False, False, True]
    assert questions[1].question_type == "multiselect"
    assert len(questions[1].options) == 5
    assert [o.is_correct for o in questions[1].options] == [True, False, True, False, True]
    assert len(questions[2].options) == 5
    assert all(not o.is_correct for o in questions[2].options)
    assert len(questions[3].options) == 2
    assert [o.is_correct for o in questions[3].options] == [True, False]


def test_cohort_quiz_importer_rejects_correct_letter_not_filled():
    xlsx = _xlsx_bytes([
        ["Topic", "Difficulty", "Time (sec)", "Question", "A", "B", "C", "D", "E", "Correct Answer"],
        ["EPS", "Easy", 15, "Missing option E", "Opt1", "Opt2", "Opt3", "Opt4", None, "E"],
    ])

    questions, errors = parse_cohort_quiz_question_import(xlsx)

    assert questions == []
    assert len(errors) == 1
    assert "Row 2" in errors[0]


def test_assessment_importer_supports_six_options_and_rejects_unfilled_letter():
    xlsx = _xlsx_bytes([
        [
            "Category", "Scenario / Question",
            "Option A", "Option B", "Option C", "Option D", "Option E", "Option F",
            "Correct Answer",
        ],
        [
            "Safety", "Six option scenario",
            "A text", "B text", "C text", "D text", "E text", "F text",
            "E",
        ],
        [
            "Safety", "Bad letter scenario",
            "A text", "B text", "C text", "D text", None, None,
            "E",
        ],
    ])

    questions, errors = parse_assessment_question_import(xlsx)

    assert len(questions) == 1
    assert len(questions[0].options) == 6
    assert [o.is_correct for o in questions[0].options] == [False, False, False, False, True, False]
    assert len(errors) == 1
    assert "Row 3" in errors[0]


def test_game_importer_supports_five_options_and_header_alias():
    xlsx = _xlsx_bytes([
        ["Prompt", "Option A", "Option B", "Option C", "Option D", "Option E", "Correct Option"],
        ["Which option is right?", "A1", "B1", "C1", "D1", "E1", "E"],
        ["Invalid letter?", "A1", "B1", "C1", "D1", None, "E"],
    ])

    questions, errors = parse_game_question_import(xlsx)

    assert len(questions) == 1
    assert len(questions[0].options) == 5
    assert [o.is_correct for o in questions[0].options] == [False, False, False, False, True]
    assert len(errors) == 1
    assert "Row 3" in errors[0]


def test_pre_session_quiz_importer_supports_six_options_xlsx_and_csv():
    xlsx = _xlsx_bytes([
        [
            "Question ID", "Category / Topic", "Scenario / Question",
            "Option A", "Option B", "Option C", "Option D", "Option E", "Option F",
            "Correct Answer",
        ],
        ["P01", "EPS", "Six option readiness question", "O1", "O2", "O3", "O4", "O5", "O6", "F"],
        ["P02", "EPS", "Prefix explanation match", "O1", "O2", "O3", "O4", "O5", None, "E - Explanation"],
    ])

    items, errors = parse_question_import_bytes(xlsx, "six_options.xlsx")

    assert errors == []
    assert len(items) == 2
    assert len(items[0].options) == 6
    assert [o["is_correct"] for o in items[0].options] == [False, False, False, False, False, True]
    assert len(items[1].options) == 5
    assert [o["is_correct"] for o in items[1].options] == [False, False, False, False, True]

    csv_bytes = (
        "question_id,category,question_text,option_a,option_b,option_c,option_d,option_e,option_f,correct_answer\n"
        "C01,Power,Six option csv?,A1,B1,C1,D1,E1,F1,F\n"
    ).encode("utf-8")

    csv_items, csv_errors = parse_question_import_bytes(csv_bytes, "six_options.csv")

    assert csv_errors == []
    assert len(csv_items) == 1
    assert len(csv_items[0].options) == 6
    assert csv_items[0].options[5] == {"text": "F1", "is_correct": True}
