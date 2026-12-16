"""Compatibility entry point for existing Codex reviewer configurations."""

if __package__:
    from .reviewer import main
else:
    from reviewer import main


if __name__ == "__main__":
    main("codex")

