"""Additional Peak browser acceptance checks. Only run against a fresh in-memory demo."""
from playwright.sync_api import sync_playwright
from datetime import datetime,timedelta
import xml.etree.ElementTree as ET
import os, csv, traceback
BASE='http://127.0.0.1:3000'
errors=[]
passed=[]
def check(name):
    passed.append(name)
    print("PASS",name,flush=True)
def press(p,label):
    p.get_by_role('button',name=label,exact=True).first.click()
def expect_text(p,text):
    p.get_by_text(text,exact=False).first.wait_for()
def nav(p,name):
    p.locator('#app[aria-busy=true]').wait_for(state='hidden')
    with p.expect_response('**/api/state') as state:
        press(p,name)
    assert state.value.ok
    p.get_by_role('heading',name=name,exact=True).first.wait_for()
    p.locator('#app[aria-busy=true]').wait_for(state='hidden')
def form(p,action,**fields):
    f=p.locator('form[data-action="'+action+'"]')
    for key,value in fields.items():
        item=f.locator('[name="'+key+'"]')
        if item.evaluate('el=>el.tagName')=='SELECT':item.select_option(str(value))
        else:item.fill(str(value))
    with p.expect_response(lambda r:r.url.endswith('/api/'+action)) as response:
        f.locator('button.dark').click()
    assert response.value.ok, (action,response.value.text())
    p.locator('dialog').wait_for(state='hidden')
    p.locator('#app[aria-busy=true]').wait_for(state='hidden')
def login(role,width=1420):
    p=browser.new_page(viewport={'width':width,'height':920})
    p.set_default_timeout(4000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('dialog',lambda d:d.accept())
    p.goto(BASE)
    press(p,role)
    p.locator('aside').wait_for()
    return p
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,**({'executable_path':os.environ['QA_CHROME']} if os.environ.get('QA_CHROME') else {}))
    m=login('Member',390)
    o=login('Owner')
    s=login('Staff')
    def test(name,fn):
        try:
            fn()
            check(name)
        except Exception as exc:
            traceback.print_exc()
            errors.append(name)
            print('FAIL',name,str(exc)[:380],flush=True)
            for p in [m,o,s]:
                p.reload()
                p.locator('aside').wait_for()
    def tickets():
        nav(m,'Support')
        press(m,'New ticket')
        form(m,'ticket',body='Locker access question')
        nav(s,'Operations')
        expect_text(s,'Locker access question')
        press(s,'Respond')
        form(s,'resolve',reply='Visit the front desk')
        nav(m,'Support')
        expect_text(m,'Visit the front desk')
    def review():
        nav(m,'Support')
        form(m,'review',body='Great facilities')
        assert not m.request.get(BASE+'/api/catalog').json()['reviews']
        nav(o,'Operations')
        with o.expect_response('**/api/state') as state:
            press(o,'Publish')
        assert state.value.ok
        o.locator('#app[aria-busy=true]').wait_for(state='hidden')
        p=browser.new_page()
        p.set_default_timeout(4000)
        p.goto(BASE+'/discover')
        expect_text(p,'Great facilities')
        with o.expect_response('**/api/state') as state:
            press(o,'Hide')
        assert state.value.ok
        o.locator('#app[aria-busy=true]').wait_for(state='hidden')
        assert not p.request.get(BASE+'/api/catalog').json()['reviews']
    def ops():
        nav(o,'Operations')
        press(o,'Adjust stock')
        form(o,'stock',item='Training belt',qty=12)
        nav(s,'Operations')
        expect_text(s,'Training belt')
        press(s,'Adjust stock')
        form(s,'stock',item='Training belt',qty=-5)
        assert s.request.get(BASE+'/api/state').json()['stock'][0]['qty']==7
        press(s,'New ticket')
        form(s,'ticket',kind='Incident',body='Broken tile')
        nav(o,'Operations')
        expect_text(o,'Broken tile')
    def shift():
        nav(o,'Operations')
        press(o,'Schedule shift')
        form(o,'shift',uid=2,start=(datetime.now()+timedelta(days=2)).strftime('%Y-%m-%dT12:00'),price='25.50')
        nav(s,'Operations')
        expect_text(s,'$25.50')
        with o.expect_response('**/api/state') as state:
            press(o,'Cancel')
        assert state.value.ok
        o.locator('#app[aria-busy=true]').wait_for(state='hidden')
        assert not o.request.get(BASE+'/api/state').json()['shifts']
    def measurements():
        nav(m,'Progress')
        for mass in [70,72]:
            press(m,'Add reading')
            form(m,'measure',mass=mass,waist=80)
        m.locator('svg[aria-label*="trend"]').nth(1).wait_for()
        assert m.locator('svg[aria-label*="trend"]').count()==2
        with m.expect_response('**/api/eraseMeasure') as resp:
            press(m,'Delete')
        assert resp.value.ok
        m.wait_for_load_state('networkidle')
        assert len(m.request.get(BASE+'/api/state').json()['measures'])==1
        assert 'measures' not in o.request.get(BASE+'/api/state').json()
    def vacation():
        nav(m,'Billing')
        press(m,'Vacation pause')
        form(m,'vacation',days=2)
        with m.expect_response('**/api/state') as state:
            press(m,'Resume now')
        assert state.value.ok
        m.locator('#app[aria-busy=true]').wait_for(state='hidden')
        assert m.request.get(BASE+'/api/state').json()['me']['state']=='Active'
    def exports():
        nav(o,'Executive')
        press(o,'90 days')
        press(o,'Peak Harbor')
        with o.expect_download() as info: press(o,'Excel XML')
        cells=[c.text for c in ET.parse(info.value.path()).iter() if c.tag.endswith('Data')]
        assert 'Peak Harbor' in cells and '90 days' in cells
        assert o.pdf(format='A4').startswith(b'%PDF')
        nav(o,'Billing')
        with o.expect_download() as info:press(o,'Export CSV')
        with open(info.value.path()) as f:rows=list(csv.DictReader(f))
        assert len(rows)==len(o.request.get(BASE+'/api/state').json()['payments'])
    def group():
        nav(o,'Operations')
        press(o,'New group')
        form(o,'sponsor',name='QA Group',kind='Family',discount=20,seats=3)
        press(o,'Assign member')
        form(o,'linkGroup',uid=4,sponsor='QA Group')
        nav(m,'Billing')
        expect_text(m,'QA Group')
        nav(o,'Members')
        o.locator('[data-a=manage][data-id="4"]').first.click()
        form(o,'sell',plan='Essential')
        nav(m,'Billing')
        expect_text(m,'$31.20')
    def maptest():
        nav(o,'Equipment')
        press(o,'Place machine')
        form(o,'pin',id=1,slot=34)
        nav(m,'Equipment')
        m.locator('.gridmap [data-id="1"]').click()
        expect_text(m,'Treadmill 01')
        press(m,'Close')
    def inbox():
        nav(o,'Inbox')
        press(o,'Message members')
        form(o,'announce',body='New timetable posted')
        nav(m,'Inbox')
        expect_text(m,'New timetable posted')
        with m.expect_response('**/api/state') as state:
            press(m,'Mark read')
        assert state.value.ok
        m.locator('#app[aria-busy=true]').wait_for(state='hidden')
        assert all(n['seen'] for n in m.request.get(BASE+'/api/state').json()['notices'])
    def preferences():
        nav(m,'Classes')
        for action in ['saveClass','favorite']:
            with m.expect_response('**/api/state') as state:
                m.locator('[data-a='+action+']').first.click()
            assert state.value.ok
            m.locator('#app[aria-busy=true]').wait_for(state='hidden')
        m.reload()
        st=m.request.get(BASE+'/api/state').json()
        assert len(st['favorites'])==len(st['saved'])==1
    def community():
        nav(o,'Operations')
        form(o,'job',title='Evening coach',description='Part time')
        expect_text(o,'Evening coach')
        p=browser.new_page(viewport={'width':390,'height':900})
        p.set_default_timeout(5000)
        p.goto(BASE+'/discover')
        expect_text(p,'Evening coach')
        press(p,'Express interest')
        form(p,'inquire',email='candidate@example.test',body='Evening coach inquiry')
        nav(o,'Operations')
        expect_text(o,'Evening coach inquiry')
        form(p,'ask',question='How does the trial work?')
        expect_text(p,'A trial lasts seven days')
        nav(o,'Executive')
        expect_text(o,'Paid churn')
        expect_text(o,'On-time renewal')
        nav(m,'Account')
        form(m,'preferences',birthday='05-01')
        m.locator('[name=birthday][value="05-01"]').wait_for()
    for f in [community,tickets,review,ops,shift,measurements,vacation,exports,group,maptest,inbox,preferences]:
        test(f.__name__,f)
    browser.close()
print('Results',len(passed),'passed',errors)
assert not errors
