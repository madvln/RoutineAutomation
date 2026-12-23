import unittest

from routine_service import RoutineDetector, make_signature, normalize_url


class RoutineServiceTests(unittest.TestCase):
    def test_normalizes_dynamic_url_segments(self) -> None:
        self.assertEqual(
            normalize_url("http://LOCALHOST:8000/api/services/18"),
            "http://localhost:8000/api/services/{id}",
        )

    def test_ignores_dynamic_payload_fields(self) -> None:
        first = {
            "method": "PATCH",
            "url": "http://localhost:8000/api/services/18",
            "postData": {"status": "В работе", "timestamp": 123},
        }
        second = {
            "method": "PATCH",
            "url": "http://localhost:8000/api/services/7",
            "postData": {"status": "В работе", "timestamp": 456},
        }

        self.assertEqual(make_signature(first), make_signature(second))

    def test_detects_routine_after_three_matches(self) -> None:
        detector = RoutineDetector(threshold=3)
        request = {
            "method": "PATCH",
            "url": "http://localhost:8000/api/services/18",
            "postData": {"status": "В работе"},
        }

        first = detector.observe(request)
        request["url"] = "http://localhost:8000/api/services/7"
        second = detector.observe(request)
        third = detector.observe(request)

        self.assertFalse(first["routineDetected"])
        self.assertFalse(second["routineDetected"])
        self.assertTrue(third["routineDetected"])
        self.assertEqual(third["occurrences"], 3)

    def test_different_action_is_not_a_match(self) -> None:
        detector = RoutineDetector(threshold=3)
        request = {
            "method": "PATCH",
            "url": "http://localhost:8000/api/services/18",
            "postData": {"status": "В работе"},
        }

        first = detector.observe(request)
        request["postData"]["status"] = "Готово"
        changed = detector.observe(request)

        self.assertEqual(first["occurrences"], 1)
        self.assertEqual(changed["occurrences"], 1)
        self.assertFalse(changed["routineDetected"])


if __name__ == "__main__":
    unittest.main()
