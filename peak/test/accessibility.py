"""Run axe against the public pages and the four demo roles on localhost."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

source=(Path(__file__).resolve().parents[1]/'node_modules/axe-core/axe.min.js').read_text()
base='http://127.0.0.1:3000'
with sync_playwright() as pw:
    options={'executable_path':os.environ['QA_CHROME']} if os.environ.get('QA_CHROME') else {}
    browser=pw.chromium.launch(headless=True,**options)
    failures=[]
    for role in ['Login','Discover','Owner','Trainer','Staff','Member']:
        p=browser.new_page(viewport={'width':390 if role in ('Member','Discover') else 1366,'height':920})
        print('Checking',role,flush=True)
        p.add_init_script(script=source)
        p.goto(base+('/discover' if role=='Discover' else ''))
        p.locator('h1').wait_for(state='attached')
        if role not in ('Login','Discover'):
            p.get_by_role('button',name=role,exact=True).click()
            p.locator('aside').wait_for()
        violations=p.evaluate("""async ()=>(await axe.run(document, {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes.slice(0,2).map(n=>[n.target,n.failureSummary])])""")
        for rule,impact,count,nodes in violations:
            print(role,rule,impact,count,nodes,flush=True)
            failures.append((role,rule))
        p.close()
    browser.close()
    assert not failures,failures
    print('axe passed on six pages')
