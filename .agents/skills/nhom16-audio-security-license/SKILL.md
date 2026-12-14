---
name: nhom16-audio-security-license
description: Validates audio MIME/duration, sync deletion, and 4-layer OSS licenses.
---
# Nhom 16 Audio Security & License Guard
> Upstream: trailofbits/skills (CC BY-SA 4.0)
1. Check MIME via finfo_file() and delete audio files synchronously on record removal.
2. Track 4 license layers in THIRD_PARTY_LICENSES.md (MIT, libs, Whisper/PhoWhisper, Common Voice).