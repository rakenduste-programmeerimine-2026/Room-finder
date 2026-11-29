"""OR-Tools CP-SAT solver for the time and room matching (#16, #22).

The only Python in the project (CLAUDE.md Stack). It chooses one pair from the
columnar problem built by `src/lib/matching/problem.ts`; everything else is
TypeScript. See docs/matching/solver.md.

HTTP (Vercel Function): POST /api/solve with `Authorization: Bearer <SOLVER_SECRET>`
and the problem as JSON; answers {"pair": <index or null>}.
Command line (tests): a JSON list of problems on stdin, a JSON list of answers on stdout.
"""

import hmac
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler

from ortools.sat.python import cp_model

# Constants open to change (#16).
MAX_PAIRS = 100_000
MAX_BODY_BYTES = 4_500_000
TIME_LIMIT_SECONDS = 10.0


class ProblemError(ValueError):
    """The request is not a valid problem."""


class SolveError(RuntimeError):
    """CP-SAT did not prove an optimum in time."""


# The largest integer TypeScript sends exactly; larger ones also crash CP-SAT.
MAX_INT = 2**53 - 1


def _ints(problem, key, length=None):
    values = problem.get(key) if isinstance(problem, dict) else None
    if not isinstance(values, list) or not all(type(v) is int for v in values):
        raise ProblemError(f"{key} must be a list of integers")
    if any(not -MAX_INT <= v <= MAX_INT for v in values):
        raise ProblemError(f"{key} must be a list of integers between {-MAX_INT} and {MAX_INT}")
    if length is not None and len(values) != length:
        raise ProblemError(f"{key} must have {length} items")
    return values


def solve(problem):
    """Returns {"pair": index} of the lexicographically best pair, or {"pair": None} without pairs."""
    room_fit = _ints(problem, "roomFit")
    room_rank = _ints(problem, "roomRank", len(room_fit))
    start_clash = _ints(problem, "startClash")
    pair_room = _ints(problem, "pairRoom")
    pair_start = _ints(problem, "pairStart", len(pair_room))
    if len(pair_room) > MAX_PAIRS:
        raise ProblemError(f"at most {MAX_PAIRS} pairs")
    if any(not 0 <= r < len(room_fit) for r in pair_room) or any(
        not 0 <= s < len(start_clash) for s in pair_start
    ):
        raise ProblemError("a pair refers to a missing room or start")
    if not pair_room:
        return {"pair": None}

    model = cp_model.CpModel()
    chosen = [model.new_bool_var(f"x{i}") for i in range(len(pair_room))]
    model.add_exactly_one(chosen)

    # Lexicographic tiers, each minimised and then fixed (one solve per tier,
    # so no scaled objective can overflow). Start index then room rank makes
    # the optimum unique.
    #
    # No solution hints (#22). Any single pair is a valid solution and presolve
    # finds each tier's optimum almost at once, so a hint from the previous tier
    # saves nothing; at 100k pairs adding it cost about 0.86 s per tier, more
    # than the solve. When solver functionality is added (for example several
    # events at once, or constraints that link pairs), have an independent agent
    # (performance-analyst) check whether hints are worth adding back.
    tiers = [
        [start_clash[s] for s in pair_start],
        [-room_fit[r] for r in pair_room],
        list(pair_start),
        [room_rank[r] for r in pair_room],
    ]
    solver = cp_model.CpSolver()
    solver.parameters.num_workers = 1
    deadline = time.monotonic() + TIME_LIMIT_SECONDS
    for coefficients in tiers:
        objective = cp_model.LinearExpr.weighted_sum(chosen, coefficients)
        model.minimize(objective)
        solver.parameters.max_time_in_seconds = max(deadline - time.monotonic(), 0.01)
        if solver.solve(model) != cp_model.OPTIMAL:
            raise SolveError("no proven optimum within the time limit")
        model.add(objective == round(solver.objective_value))

    return {"pair": next(i for i, v in enumerate(chosen) if solver.boolean_value(v))}


class handler(BaseHTTPRequestHandler):  # noqa: N801 - the name Vercel looks for
    def do_POST(self):
        secret = os.environ.get("SOLVER_SECRET", "")
        given = self.headers.get("Authorization", "")
        # Refuses every call while the secret is unset (#22).
        if not secret or not hmac.compare_digest(given.encode(), f"Bearer {secret}".encode()):
            return self._answer(401, {"error": "unauthorized"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if not 0 < length <= MAX_BODY_BYTES:
            return self._answer(413 if length > 0 else 400, {"error": "missing or too large body"})
        try:
            return self._answer(200, solve(json.loads(self.rfile.read(length))))
        except ValueError as error:  # ProblemError and invalid JSON
            return self._answer(400, {"error": str(error)})
        except SolveError as error:
            return self._answer(503, {"error": str(error)})

    def _answer(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def _main():
    answers = []
    for problem in json.load(sys.stdin):
        try:
            answers.append(solve(problem))
        except (ProblemError, SolveError) as error:
            answers.append({"error": str(error)})
    json.dump(answers, sys.stdout)


if __name__ == "__main__":
    _main()
