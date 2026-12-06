"""Generate the contract types before any test imports them (generate_contracts.py)."""

from importlib import invalidate_caches

from generate_contracts import generate


generate()
# Make the generated namespace visible to import finders that cached this directory.
invalidate_caches()
