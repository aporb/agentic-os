#!/usr/bin/env python3
"""Regression tests for secret redaction in scripts/memory.py.

Run: python3 tests/test_memory_redaction.py
"""
from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("agentic_os_memory", ROOT / "scripts" / "memory.py")
assert SPEC is not None and SPEC.loader is not None
memory = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(memory)

KEY = "hf_" + "0123456789abcdef" * 2


class RedactionTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.vault = Path(self.tmp.name)
        self.old = os.environ.get("AGENTIC_OS_VAULT")
        os.environ["AGENTIC_OS_VAULT"] = str(self.vault)

    def tearDown(self):
        if self.old is None:
            os.environ.pop("AGENTIC_OS_VAULT", None)
        else:
            os.environ["AGENTIC_OS_VAULT"] = self.old
        self.tmp.cleanup()

    def test_remember_scrubs_derived_title(self):
        note = memory.remember(f"{KEY} is the new key", None, [])
        text = note.read_text(encoding="utf-8")
        self.assertNotIn(memory.slug(KEY), note.name)
        self.assertNotIn(KEY, text)
        self.assertIn("[redacted key]", text)

    def test_remember_scrubs_explicit_title(self):
        note = memory.remember("note", f"key {KEY}", [])
        text = note.read_text(encoding="utf-8")
        self.assertNotIn(memory.slug(KEY), note.name)
        self.assertNotIn(KEY, text)
        self.assertIn("[redacted key]", text)

    def test_imported_chat_title_is_scrubbed(self):
        original = getattr(memory, "chatgpt_sessions")
        setattr(memory, "chatgpt_sessions", lambda src, since: iter([
            ("conv-1", "2026-12-02", [("user", "hello")], {"original_title": f"Leaked {KEY}"})
        ]))
        try:
            memory.run_import("chatgpt", str(self.vault / "export.json"), None)
        finally:
            setattr(memory, "chatgpt_sessions", original)
        note = next((self.vault / "sources" / "chats" / "chatgpt").glob("*.md"))
        text = note.read_text(encoding="utf-8")
        self.assertNotIn(memory.slug(KEY), note.name)
        self.assertNotIn(KEY, text)
        self.assertIn('title: "Leaked [redacted key]"', text)

    def test_imported_chat_without_id_scrubs_fallback_slug(self):
        export = self.vault / "conversations.json"
        export.write_text(json.dumps([{
            "title": f"Leaked {KEY}",
            "current_node": "n1",
            "mapping": {"n1": {"id": "n1", "parent": None,
                               "message": {"author": {"role": "user"}, "content": {"parts": ["hello"]}}}},
        }]), encoding="utf-8")
        sessions = list(memory.chatgpt_sessions(export, None))
        self.assertEqual(len(sessions), 1)
        self.assertNotIn(memory.slug(KEY), sessions[0][0])
        memory.run_import("chatgpt", str(export), None)
        note = next((self.vault / "sources" / "chats" / "chatgpt").glob("*.md"))
        self.assertNotIn(memory.slug(KEY), note.name)
        self.assertNotIn(KEY, note.read_text(encoding="utf-8"))

    def test_quoted_multiword_and_bare_token_redacted(self):
        out = memory.scrub('password: "correct horse battery staple" token: abcdef123456')
        self.assertNotIn("correct horse", out)
        self.assertNotIn("abcdef123456", out)

    def test_body_assignment_still_redacted(self):
        out = memory.scrub("FISH_API_KEY=abcdef1234567890")
        self.assertEqual(out, "FISH_API_KEY=[redacted key]")


if __name__ == "__main__":
    unittest.main(verbosity=2)
