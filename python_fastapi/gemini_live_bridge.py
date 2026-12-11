import array
import asyncio
import base64
import json
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types

from config import Settings
from logger import log_step
from models import CallOutcome, InterestedLeadRow, RawLead


def resample_pcm16_linear(pcm_bytes: bytes, src_rate: int, dst_rate: int) -> bytes:
    """
    Pure-Python linear PCM 16-bit mono resampler (works across Python 3.11–3.13+
    without relying on removed `audioop`).
    Converts Exotel 8kHz <-> Gemini Live 16kHz input / 24kHz output.
    """
    if src_rate == dst_rate or not pcm_bytes:
        return pcm_bytes

    samples = array.array("h")
    samples.frombytes(pcm_bytes)
    src_len = len(samples)
    if src_len == 0:
        return b""

    dst_len = max(1, int(round(src_len * dst_rate / src_rate)))
    ratio = (src_len - 1) / max(1, dst_len - 1)
    out = array.array("h", [0] * dst_len)

    for i in range(dst_len):
        pos = i * ratio
        idx = int(pos)
        frac = pos - idx
        if idx + 1 < src_len:
            val = samples[idx] * (1.0 - frac) + samples[idx + 1] * frac
        else:
            val = samples[idx]
        out[i] = max(-32768, min(32767, int(round(val))))

    return out.tobytes()


class GeminiLiveBridge:
    """Bridges Exotel Voicebot WebSocket audio to Gemini Live API (Hindi voice) and classifies call outcomes."""

    def __init__(self, settings: Settings, logger: logging.Logger) -> None:
        self.settings = settings
        self.logger = logger
        self.live_client = genai.Client(
            api_key=settings.gemini_api_key,
            http_options={"api_version": "v1beta"},
        )
        self.analysis_client = genai.Client(api_key=settings.gemini_api_key)

    def build_hindi_system_instruction(self, customer_name: str) -> str:
        return (
            f"आप '{self.settings.brand_store_name}' की एक विनम्र और स्पष्ट हिंदी सेल्स असिस्टेंट हैं। "
            f"आप अभी ग्राहक '{customer_name}' से फोन पर बात कर रही हैं। "
            "1) पहले नमस्ते कहकर ग्राहक का नाम लें और 1-2 छोटे वाक्यों में नए कलेक्शन (Men, Women, Kids) की जानकारी दें। "
            "2) पूछें कि क्या वे किसी खास कैटेगरी (Men / Women / Kids) में रुचि रखते हैं। "
            "3) अगर रुचि दिखाएं तो कैटेगरी, पसंद और फॉलो-अप समय नोट करें। "
            "4) अगर व्यस्त हों या रुचि न हो तो विनम्रता से धन्यवाद कहकर कॉल समाप्त करें। "
            "छोटे, स्वाभाविक हिंदी वाक्यों में बोलें।"
        )

    async def handle_exotel_stream(
        self,
        websocket: WebSocket,
        lead: RawLead,
        call_sid: str,
    ) -> list[str]:
        """
        Handles bidirectional streaming:
          Exotel WS (8kHz PCM16 base64) -> resample 16kHz -> Gemini Live API
          Gemini Live API (24kHz PCM16) -> resample 8kHz -> Exotel WS (base64)
        Returns the collected conversation transcript lines.
        """
        transcript: list[str] = []
        stream_sid: str | None = None

        live_config = types.LiveConnectConfig(
            response_modalities=[types.Modality.AUDIO],
            speech_config=types.SpeechConfig(
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(
                        voice_name=self.settings.gemini_voice_name
                    )
                )
            ),
            input_audio_transcription=types.AudioTranscriptionConfig(),
            output_audio_transcription=types.AudioTranscriptionConfig(),
            system_instruction=self.build_hindi_system_instruction(lead.name),
        )

        log_step(
            self.logger,
            "GEMINI_LIVE",
            f"Connecting Gemini Live ({self.settings.gemini_live_model}) in Hindi for {lead.name}.",
            lead_phone=lead.phone,
            call_sid=call_sid,
        )

        async with self.live_client.aio.live.connect(
            model=self.settings.gemini_live_model,
            config=live_config,
        ) as session:
            # Prompt Gemini to open the conversation immediately in Hindi
            await session.send_realtime_input(
                text=f"कॉल जुड़ गई है। कृपया {lead.name} को हिंदी में विनम्र अभिवादन करें।"
            )

            async def exotel_to_gemini() -> None:
                nonlocal stream_sid
                try:
                    while True:
                        raw_msg = await websocket.receive_text()
                        event = json.loads(raw_msg)
                        event_type = event.get("event")

                        if event_type == "start":
                            stream_sid = event.get("stream_sid") or event.get("start", {}).get("stream_sid")
                            log_step(
                                self.logger,
                                "EXOTEL_STREAM",
                                f"Exotel media stream started (stream_sid={stream_sid}).",
                                lead_phone=lead.phone,
                                call_sid=call_sid,
                            )
                        elif event_type == "media":
                            payload_b64 = event.get("media", {}).get("payload")
                            if payload_b64:
                                pcm_8k = base64.b64decode(payload_b64)
                                pcm_16k = resample_pcm16_linear(pcm_8k, 8000, 16000)
                                await session.send_realtime_input(
                                    audio=types.Blob(
                                        data=pcm_16k,
                                        mime_type="audio/pcm;rate=16000",
                                    )
                                )
                        elif event_type == "stop":
                            break
                except WebSocketDisconnect:
                    log_step(
                        self.logger,
                        "EXOTEL_STREAM",
                        "Exotel WebSocket disconnected.",
                        lead_phone=lead.phone,
                        call_sid=call_sid,
                    )

            async def gemini_to_exotel() -> None:
                async for message in session.receive():
                    server_content = message.server_content
                    if not server_content:
                        continue

                    if server_content.input_transcription and server_content.input_transcription.text:
                        transcript.append(f"Customer: {server_content.input_transcription.text.strip()}")

                    if server_content.output_transcription and server_content.output_transcription.text:
                        transcript.append(f"Agent: {server_content.output_transcription.text.strip()}")

                    if server_content.model_turn:
                        for part in server_content.model_turn.parts:
                            if part.inline_data and part.inline_data.data:
                                pcm_8k = resample_pcm16_linear(part.inline_data.data, 24000, 8000)
                                media_frame = {
                                    "event": "media",
                                    "stream_sid": stream_sid or call_sid,
                                    "media": {
                                        "payload": base64.b64encode(pcm_8k).decode("ascii")
                                    },
                                }
                                await websocket.send_text(json.dumps(media_frame))

            exotel_task = asyncio.create_task(exotel_to_gemini())
            gemini_task = asyncio.create_task(gemini_to_exotel())
            done, pending = await asyncio.wait(
                {exotel_task, gemini_task},
                return_when=asyncio.FIRST_COMPLETED,
            )
            for task in pending:
                task.cancel()
            for task in done:
                exc = task.exception()
                if exc and not isinstance(exc, asyncio.CancelledError):
                    raise exc

        return transcript

    async def analyze_transcript(
        self,
        lead: RawLead,
        transcript: list[str],
        exotel_terminal_status: str | None = None,
    ) -> CallOutcome:
        """Uses Gemini to classify final Status and extract Interested_Leads fields."""
        if exotel_terminal_status in {"no-answer", "busy", "failed"} and not transcript:
            return CallOutcome(
                status="No Answer",
                interested=False,
                gender="Men",
                interested_category="",
                notes=f"Exotel status: {exotel_terminal_status}",
            )

        if not transcript:
            return CallOutcome(
                status="No Answer",
                interested=False,
                gender="Men",
                interested_category="",
                notes="No customer audio captured during call.",
            )

        joined_transcript = "\n".join(transcript)
        prompt = (
            "Analyze the following Hindi/Hinglish outbound sales call transcript and return strict JSON.\n"
            "Rules:\n"
            "- status MUST be one of: 'Called', 'No Answer', 'Not Interested'.\n"
            "- If the customer showed interest, set status='Called' and interested=true.\n"
            "- If the customer declined or asked not to call, set status='Not Interested' and interested=false.\n"
            "- gender MUST be one of: 'Men', 'Women', 'Kids' (infer from requested product segment).\n"
            "- interested_category: concise product category (e.g. 'Festive Kurtis', 'Men Denim', 'Kids Jackets').\n"
            "- notes: 1-2 line concise call summary including follow-up preference.\n\n"
            f"Customer Name: {lead.name}\n"
            f"Transcript:\n{joined_transcript}"
        )

        try:
            response = await asyncio.to_thread(
                self.analysis_client.models.generate_content,
                model=self.settings.gemini_analysis_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=CallOutcome,
                ),
            )
            outcome = CallOutcome.model_validate_json(response.text)
            log_step(
                self.logger,
                "CALL_ANALYSIS",
                f"Classified call as status='{outcome.status}', interested={outcome.interested}.",
                lead_phone=lead.phone,
            )
            return outcome
        except Exception as exc:
            log_step(
                self.logger,
                "CALL_ANALYSIS",
                f"Failed to classify transcript via Gemini: {exc}",
                level="ERROR",
                lead_phone=lead.phone,
                exc=exc,
            )
            return CallOutcome(
                status="Called",
                interested=False,
                gender="Men",
                interested_category="",
                notes=f"Fallback status after analysis error: {exc}",
            )

    def build_interested_row(self, lead: RawLead, outcome: CallOutcome) -> InterestedLeadRow:
        now_ist = datetime.now(ZoneInfo(self.settings.timezone)).strftime("%Y-%m-%d %H:%M:%S IST")
        return InterestedLeadRow(
            name=lead.name,
            phone=lead.phone,
            gender=outcome.gender,
            interested_category=outcome.interested_category or "General Apparel",
            date_time=now_ist,
            notes=outcome.notes or "Interested customer from Gemini Live Hindi call.",
        )
