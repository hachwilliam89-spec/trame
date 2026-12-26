"""Vérification d'ajustements par la PE, en HTTP synchrone (US-070, ADR-0005).

Route interne : seule l'API l'appelle, sur le réseau privé de l'environnement. Elle ne lit ni
n'enregistre rien ; le planning et ses données viennent en entier de la demande.
"""

from collections.abc import Sequence

from fastapi import APIRouter, HTTPException

from trame_engine import contracts
from trame_engine.solver.scheduling import (
    Adjustment,
    AdjustmentCheck,
    Assignment,
    InapplicableAdjustmentError,
    InvalidProblemError,
    Schedule,
    Violation,
    check_adjustment,
    read_week,
)

router = APIRouter()


@router.post("/adjustment-checks")
def check_adjustments(
    request: contracts.EngineAdjustmentCheckRequestV1,
) -> contracts.AdjustmentChecksV1:
    """Un résultat par ajustement. 409 si l'un d'eux ne s'applique pas au planning reçu."""
    schedule = _read_schedule(request.assignments)
    try:
        week = read_week(request.problem)
        checks = [
            check_adjustment(week, schedule, _read_adjustment(adjustment))
            for adjustment in request.adjustments
        ]
    except InvalidProblemError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except InapplicableAdjustmentError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return contracts.AdjustmentChecksV1.model_validate(
        {"checks": [_to_contract(check) for check in checks]}
    )


def _read_schedule(assignments: Sequence[contracts.ScheduleAssignmentV1]) -> Schedule:
    return frozenset(
        Assignment(assignment.shift_id, assignment.employee_id) for assignment in assignments
    )


def _read_adjustment(adjustment: contracts.ScheduleAdjustmentV1) -> Adjustment:
    return Adjustment(
        removed=_read_schedule(adjustment.removed), added=_read_schedule(adjustment.added)
    )


def _to_contract(check: AdjustmentCheck) -> dict[str, object]:
    return {
        "verdict": check.verdict,
        "accepted": check.accepted,
        "violations": [_violation_to_contract(violation) for violation in check.violations],
        "coverage": [
            {
                "shiftId": coverage.shift_id,
                "requiredCount": coverage.required,
                "assignedCount": coverage.assigned,
            }
            for coverage in check.coverage
        ],
    }


def _violation_to_contract(violation: Violation) -> dict[str, object]:
    return {
        "ruleId": violation.rule_id,
        "employeeId": violation.employee_id,
        "shiftIds": violation.shift_ids,
        "blocking": violation.blocking,
        "measure": _measure_to_contract(violation),
        "missingSkills": [
            {"skillId": skill.skill_id, "expiredOn": skill.expired_on}
            for skill in violation.missing_skills
        ],
    }


def _measure_to_contract(violation: Violation) -> dict[str, int] | None:
    if violation.measured_minutes is None or violation.limit_minutes is None:
        return None
    return {
        "measuredMinutes": violation.measured_minutes,
        "limitMinutes": violation.limit_minutes,
    }
