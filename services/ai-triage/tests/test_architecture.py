"""ADR-009: the layer contract in .importlinter, run with the tests."""

from pathlib import Path
import subprocess
import sys


SERVICE_DIR = Path(__file__).resolve().parent.parent
# In its own process: import-linter configures logging, which would stop
# pytest from capturing the provider's logs in the other tests.
LINT = (
    "import sys; from importlinter.cli import lint_imports; "
    "sys.exit(lint_imports(config_filename='.importlinter', no_cache=True))"
)


def test_layers_hold():
    result = subprocess.run(
        [sys.executable, "-c", LINT], cwd=SERVICE_DIR, capture_output=True, text=True, check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr
