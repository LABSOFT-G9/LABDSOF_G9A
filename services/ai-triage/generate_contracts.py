"""Generate the Python types of the events ai-triage reads and writes (EN-02-02).

The types come from `contracts/proto`, the only source of the payload fields,
and are written to `bmc/<package>/<name>_pb2.py` next to this file (ignored by
Git). `conftest.py` runs this before the tests and the Dockerfile's
`contracts` stage before the image, so both always use the current contracts.
Run `python generate_contracts.py` once to start the app outside Docker.
"""

from importlib.resources import files
from pathlib import Path

from grpc_tools import protoc


SERVICE_DIR = Path(__file__).resolve().parent
CONTRACTS_DIR = SERVICE_DIR.parent.parent / "contracts" / "proto"
# Issue publishes TriageRequested; this service publishes TriageSuggested.
CONTRACTS = (
    "bmc/issue/v1/triage_requested.proto",
    "bmc/aitriage/v1/triage_suggested.proto",
)


def generate(out_dir: Path = SERVICE_DIR) -> None:
    """Write `<package path>/<name>_pb2.py` and its `.pyi` stub for each contract."""
    well_known = files("grpc_tools") / "_proto"
    status = protoc.main([
        "grpc_tools.protoc",
        f"--proto_path={CONTRACTS_DIR}",
        f"--proto_path={well_known}",
        f"--python_out={out_dir}",
        f"--pyi_out={out_dir}",
        *CONTRACTS,
    ])
    if status != 0:
        raise RuntimeError(f"protoc failed with status {status}")


if __name__ == "__main__":
    generate()
