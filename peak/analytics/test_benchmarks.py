import unittest

from benchmarks import run


class BenchmarkTest(unittest.TestCase):
    def test_holdouts_and_baselines(self):
        result = run()
        self.assertEqual(result['source'], 'Synthetic only')
        self.assertEqual(sum(result['rfm']['sizes']), 2000)
        self.assertTrue(0 <= result['cancellation_next_month']['auc'] <= 1)
        for metric in result['weekly_backtests'].values():
            self.assertGreaterEqual(metric['mae'], 0)
            self.assertGreater(metric['baseline_mae'], 0)
        self.assertGreater(result['retention_experiment']['targeted_standard_error'], 0)
