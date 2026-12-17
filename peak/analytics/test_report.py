import unittest
from report import features,forecast,report,synthetic

class ReportTests(unittest.TestCase):
    def test_cutoff(self):
        self.assertEqual(features([(1,1,0),(1,100,0),(2,100,0)],[],100),{})
        h=features([(4,99,5),(4,100,5)],[(4,99,450),(4,101,999)],100)
        self.assertEqual(h[4],[1,1,0,1,4.5,1])

    def test_insufficient_history(self):
        r=report([(1,1,9)],[],5,'short')
        self.assertIn('status',r['arrival_forecast'])
        self.assertNotIn('roc_auc',r['no_visit_next_28_days'])

    def test_flat(self):
        self.assertEqual(forecast([(0,d,1) for d in range(60)],60)['next_seven_daily_arrivals'],[1]*7)

    def test_no_leakage(self):
        v,p,name=synthetic()
        baseline=report(v,p,365,name)
        self.assertEqual(baseline,report(v+[(4,366,7)],p+[(4,369,100)],365,name))
        self.assertTrue(0<=baseline['no_visit_next_28_days']['roc_auc']<=1)
        self.assertGreater(baseline['gross_sales_next_90_days']['test_n'],50)

if __name__=='__main__':
    unittest.main()
