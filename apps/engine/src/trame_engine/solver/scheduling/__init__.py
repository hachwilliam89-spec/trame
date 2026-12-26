"""Planification d'une semaine (jalon 1, issue #69) : règles, couverture, résolution et PE."""

from trame_engine.solver.scheduling.adjustment import (
    Adjustment,
    AdjustmentCheck,
    InapplicableAdjustmentError,
    ShiftCoverage,
    check_adjustment,
)
from trame_engine.solver.scheduling.evaluation import (
    Evaluation,
    Shortfall,
    evaluate_schedule,
)
from trame_engine.solver.scheduling.reading import read_week
from trame_engine.solver.scheduling.rules.base import Violation
from trame_engine.solver.scheduling.solving import (
    ScheduleOutcome,
    ScheduleStatus,
    SolveParameters,
    solve_week,
)
from trame_engine.solver.scheduling.week import (
    Assignment,
    InvalidProblemError,
    MissingSkill,
    Schedule,
    Week,
)

__all__ = [
    "Adjustment",
    "AdjustmentCheck",
    "Assignment",
    "Evaluation",
    "InapplicableAdjustmentError",
    "InvalidProblemError",
    "MissingSkill",
    "Schedule",
    "ScheduleOutcome",
    "ScheduleStatus",
    "ShiftCoverage",
    "Shortfall",
    "SolveParameters",
    "Violation",
    "Week",
    "check_adjustment",
    "evaluate_schedule",
    "read_week",
    "solve_week",
]
