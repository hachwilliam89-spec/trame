"""Route `POST /adjustment-checks` du moteur (US-070)."""

from typing import Any
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from trame_engine.api.app import create_app
from trame_engine.contracts import AdjustmentChecksV1

MORNING = "2026-11-23/matin"
AFTERNOON = "2026-11-23/apres-midi"
NEXT_MORNING = "2026-11-24/matin"
CAMILLE = str(UUID(int=1))
YANIS = str(UUID(int=2))
CACES_3 = str(UUID(int=31))


def shift(shift_id: str, day: str, starts_at: str, ends_at: str) -> dict[str, Any]:
    return {
        "id": shift_id,
        "date": day,
        "shiftTemplateId": str(UUID(int=11)),
        "positionId": str(UUID(int=21)),
        "startsAt": f"{day}T{starts_at}:00+01:00",
        "endsAt": f"{day}T{ends_at}:00+01:00",
        "effectiveMinutes": 420,
        "requiredSkillIds": [CACES_3],
        "requiredCount": 1,
    }


def employee(employee_id: str, *, expires_on: str | None = None) -> dict[str, Any]:
    return {
        "id": employee_id,
        "qualifications": [{"skillId": CACES_3, "expiresOn": expires_on}],
        "contract": {"weeklyMinutesMin": 420, "weeklyMinutesMax": 2100},
    }


def assignment(shift_id: str, employee_id: str) -> dict[str, str]:
    return {"shiftId": shift_id, "employeeId": employee_id}


def request_body(adjustments: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "problem": {
            "weekStartsOn": "2026-11-23",
            "timeZone": "Europe/Paris",
            "shifts": [
                shift(MORNING, "2026-11-23", "06:00", "13:20"),
                shift(AFTERNOON, "2026-11-23", "13:30", "20:50"),
                shift(NEXT_MORNING, "2026-11-24", "06:00", "13:20"),
            ],
            "employees": [employee(CAMILLE), employee(YANIS, expires_on="2026-11-22")],
            "rules": [
                {"id": "HABILITATION_REQUISE"},
                {"id": "REPOS_QUOTIDIEN_MIN", "minimumMinutes": 660},
                {"id": "VOLUME_CONTRACTUEL"},
            ],
            "objective": {"mode": "STANDARD"},
        },
        "assignments": [assignment(AFTERNOON, CAMILLE)],
        "adjustments": adjustments,
    }


@pytest.fixture
def client() -> TestClient:
    return TestClient(create_app())


def test_chaque_ajustement_est_juge_a_part_dans_l_ordre_de_la_demande(client: TestClient) -> None:
    body = request_body(
        [
            {"removed": [], "added": [assignment(NEXT_MORNING, CAMILLE)]},
            {"removed": [assignment(AFTERNOON, CAMILLE)], "added": []},
            {
                "removed": [assignment(AFTERNOON, CAMILLE)],
                "added": [assignment(AFTERNOON, YANIS)],
            },
        ]
    )

    response = client.post("/adjustment-checks", json=body)

    assert response.status_code == 200
    short_rest, removal, expired = response.json()["checks"]
    assert short_rest == {
        "verdict": "INFEASIBLE",
        "accepted": False,
        "violations": [
            {
                "ruleId": "REPOS_QUOTIDIEN_MIN",
                "employeeId": CAMILLE,
                "shiftIds": [AFTERNOON, NEXT_MORNING],
                "blocking": True,
                "measure": {"measuredMinutes": 550, "limitMinutes": 660},
                "missingSkills": [],
            }
        ],
        "coverage": [{"shiftId": NEXT_MORNING, "requiredCount": 1, "assignedCount": 1}],
    }
    assert removal["accepted"] is True
    assert removal["violations"][0]["blocking"] is False
    assert removal["violations"][0]["measure"] == {"measuredMinutes": 0, "limitMinutes": 420}
    assert expired["accepted"] is False
    assert expired["violations"][0]["measure"] is None
    assert expired["violations"][0]["missingSkills"] == [
        {"skillId": CACES_3, "expiredOn": "2026-11-22"}
    ]
    AdjustmentChecksV1.model_validate(response.json())


def test_ajustement_d_un_planning_qui_a_change_409(client: TestClient) -> None:
    body = request_body([{"removed": [assignment(MORNING, CAMILLE)], "added": []}])

    response = client.post("/adjustment-checks", json=body)

    assert response.status_code == 409


def test_probleme_incoherent_422(client: TestClient) -> None:
    body = request_body([{"removed": [], "added": [assignment(MORNING, CAMILLE)]}])
    body["problem"]["employees"].append(employee(CAMILLE))

    response = client.post("/adjustment-checks", json=body)

    assert response.status_code == 422


def test_demande_hors_contrat_422(client: TestClient) -> None:
    response = client.post("/adjustment-checks", json=request_body([]))

    assert response.status_code == 422
