"""Optimiser au plus près d'un planning de référence (US-065, issue #122).

La couverture reste le premier critère. Parmi les plannings qui l'atteignent, le moteur garde le
plus d'affectations de référence et en ajoute le moins possible.
"""

from dataclasses import replace
from datetime import time
from uuid import UUID

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from test_coherence import RULE_SETS, schedules, weeks
from test_demo_week import demo_week
from week_builders import MORNING, WeekBuilder, day_of_week, local_instant

from trame_engine.solver.scheduling import (
    Assignment,
    InvalidProblemError,
    Schedule,
    ScheduleStatus,
    SolveParameters,
    Week,
    read_week,
    solve_week,
)

PARAMETERS = SolveParameters(time_limit_seconds=10, workers=1, seed=0)
LEA = UUID(int=1)
MARC = UUID(int=2)
MONDAY_PREFIX = "0-"


def solve(builder: WeekBuilder) -> Schedule:
    outcome = solve_week(read_week(builder.build()), PARAMETERS)
    assert outcome.status is ScheduleStatus.OPTIMAL
    assert outcome.schedule is not None
    return outcome.schedule


def one_shift_two_candidates() -> WeekBuilder:
    """Un seul shift d'une personne, que Léa ou Marc peuvent tenir : deux plannings aussi bons."""
    builder = WeekBuilder().shift("lundi-matin", day_of_week(0), MORNING)
    return builder.employee(LEA).employee(MARC)


def demo_week_in_reverse_order() -> WeekBuilder:
    """La même semaine, salariés dans l'ordre inverse : un autre planning, aussi couvrant."""
    builder = demo_week()
    builder.employees.reverse()
    return builder


def absent_all_monday(builder: WeekBuilder, employee_id: UUID) -> WeekBuilder:
    for employee in builder.employees:
        if employee["id"] == str(employee_id):
            employee["unavailabilities"] = [
                {
                    "startsAt": local_instant(day_of_week(0), time(0, 0)),
                    "endsAt": local_instant(day_of_week(1), time(0, 0)),
                }
            ]
    return builder


def monday_assignments(schedule: Schedule, employee_id: UUID) -> set[Assignment]:
    return {
        assignment
        for assignment in schedule
        if assignment.employee_id == employee_id and assignment.shift_id.startswith(MONDAY_PREFIX)
    }


@pytest.mark.parametrize("kept", [LEA, MARC])
def test_entre_deux_plannings_aussi_couvrants_le_moteur_garde_celui_de_reference(
    kept: UUID,
) -> None:
    reference = frozenset({Assignment("lundi-matin", kept)})

    schedule = solve(one_shift_two_candidates().keep_close_to(reference))

    assert schedule == reference


def test_sans_modification_le_planning_de_reference_est_rendu_tel_quel() -> None:
    reference = solve(demo_week_in_reverse_order())
    assert reference != solve(demo_week()), "La référence doit différer du planning standard."

    schedule = solve(demo_week().keep_close_to(reference))

    assert schedule == reference


def test_une_absence_ne_change_que_les_affectations_qu_elle_impose() -> None:
    reference = solve(demo_week())
    monday_workers = {
        assignment.employee_id
        for assignment in reference
        if assignment.shift_id.startswith(MONDAY_PREFIX)
    }
    absent = min(monday_workers)
    lost = monday_assignments(reference, absent)

    schedule = solve(absent_all_monday(demo_week(), absent).keep_close_to(reference))

    assert reference - schedule == lost
    added = schedule - reference
    assert len(added) <= len(lost)
    assert all(assignment.shift_id.startswith(MONDAY_PREFIX) for assignment in added)


def test_une_affectation_de_reference_hors_du_probleme_est_perdue_sans_erreur() -> None:
    reference = [
        Assignment("dimanche-nuit", LEA),
        Assignment("lundi-matin", UUID(int=99)),
        Assignment("lundi-matin", LEA),
    ]

    schedule = solve(one_shift_two_candidates().keep_close_to(reference))

    assert schedule == frozenset({Assignment("lundi-matin", LEA)})


def test_une_affectation_de_reference_en_double_est_refusee() -> None:
    twice = [Assignment("lundi-matin", LEA), Assignment("lundi-matin", LEA)]

    with pytest.raises(InvalidProblemError, match="référence"):
        read_week(one_shift_two_candidates().keep_close_to(twice).build())


@settings(max_examples=40, deadline=None, suppress_health_check=[HealthCheck.too_slow])
@given(data=st.data(), week=weeks(RULE_SETS["toutes les règles"]))
def test_la_stabilite_ne_coute_aucune_place_pourvue(data: st.DataObject, week: Week) -> None:
    reference = data.draw(schedules(week))

    standard = solve_week(week, PARAMETERS)
    stable = solve_week(replace(week, reference_schedule=reference), PARAMETERS)

    assert stable.status == standard.status
    if standard.schedule is not None and stable.schedule is not None:
        assert len(stable.schedule) == len(standard.schedule)
