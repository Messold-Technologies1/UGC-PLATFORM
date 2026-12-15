#!/usr/bin/env bash
# Runs every lesson and every test. Should finish green with no API key.
set -u
cd "$(dirname "$0")"
PY=.venv/bin/python
fail=0

echo "=== runnable lessons ==="
for f in part1_fastapi/lesson_02_pydantic.py \
         part1_fastapi/lesson_09_async_blocking.py \
         part2_llm_httpx/lesson_01_httpx_basics.py \
         part2_llm_httpx/lesson_02_first_call.py \
         part2_llm_httpx/lesson_03_streaming.py \
         part2_llm_httpx/lesson_04_retries.py \
         part2_llm_httpx/lesson_05_rate_limits.py \
         part2_llm_httpx/lesson_06_tokens.py \
         part2_llm_httpx/lesson_07_structured_output.py \
         part2_llm_httpx/lesson_08_tool_loop.py \
         part2_llm_httpx/lesson_09_caching_thinking.py \
         part2_llm_httpx/llm_client.py ; do
  if timeout 120 $PY "$f" >/dev/null 2>&1; then echo "  ok    $f"; else echo "  FAIL  $f"; fail=1; fi
done

echo
echo "=== apps import and serve ==="
for m in lesson_01_routing lesson_03_request_response lesson_04_dependencies \
         lesson_05_errors_middleware lesson_06_background_lifespan \
         lesson_07_streaming_sse lesson_08_websockets lesson_12_structure_openapi \
         lesson_10_security ; do
  if timeout 60 $PY - "$m" >/dev/null 2>&1 <<'PYC'
import sys
sys.path.insert(0, "part1_fastapi")
from fastapi.testclient import TestClient
mod = __import__(sys.argv[1])
with TestClient(mod.app) as c:
    assert c.get("/openapi.json").status_code == 200
PYC
  then echo "  ok    part1_fastapi/$m.py"; else echo "  FAIL  part1_fastapi/$m.py"; fail=1; fi
done

if timeout 60 $PY - >/dev/null 2>&1 <<'PYC'
import sys; sys.path.insert(0, ".")
from fastapi.testclient import TestClient
from part3_integration.app import app
with TestClient(app) as c:
    assert c.get("/openapi.json").status_code == 200
PYC
then echo "  ok    part3_integration/app.py"; else echo "  FAIL  part3_integration/app.py"; fail=1; fi

echo
echo "=== test suites ==="
timeout 300 $PY -m pytest -q || fail=1

echo
[ $fail -eq 0 ] && echo "ALL GREEN" || echo "SOMETHING FAILED"
exit $fail
