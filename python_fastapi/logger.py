import logging
import os
from logging.handlers import RotatingFileHandler
from config import get_settings


def setup_logger(name: str = "vaanidial") -> logging.Logger:
    """Configures structured console + rotating file logging for every pipeline step."""
    settings = get_settings()
    logger = logging.getLogger(name)

    if logger.handlers:
        return logger

    level = getattr(logging, settings.log_level.upper(), logging.INFO)
    logger.setLevel(level)

    formatter = logging.Formatter(
        fmt="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    console_handler = logging.StreamHandler()
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    log_dir = os.path.dirname(settings.log_file)
    if log_dir:
        os.makedirs(log_dir, exist_ok=True)

    file_handler = RotatingFileHandler(
        settings.log_file,
        maxBytes=5 * 1024 * 1024,
        backupCount=5,
        encoding="utf-8",
    )
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)
    return logger


def log_step(
    logger: logging.Logger,
    step: str,
    message: str,
    level: str = "INFO",
    lead_phone: str | None = None,
    call_sid: str | None = None,
    exc: Exception | None = None,
) -> None:
    """Helper to emit uniform step-tagged log lines across all services."""
    parts = [f"step={step}"]
    if lead_phone:
        parts.append(f"phone={lead_phone}")
    if call_sid:
        parts.append(f"call_sid={call_sid}")
    prefix = " | ".join(parts)
    full_message = f"{prefix} | {message}"

    if level == "ERROR":
        logger.error(full_message, exc_info=exc is not None)
    elif level == "WARN":
        logger.warning(full_message)
    else:
        logger.info(full_message)
