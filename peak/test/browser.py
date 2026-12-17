"""Optional UI smoke test. Run with a fresh local demo server on port 3000."""
from io import BytesIO
from PIL import Image
import zxingcpp
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    errors=[]
    def page(role,width):
        page=browser.new_page(viewport={"width":width,"height":935})
        page.set_default_timeout(3500)
        page.on("pageerror",lambda err:errors.append(str(err)))
        page.goto("http://127.0.0.1:3000")
        click(page,role)
        page.locator('aside').wait_for()
        return page
    def click(page,label):
        page.get_by_role("button",name=label,exact=True).first.click()
    admin=page("Owner",1440)
    admin.wait_for_timeout(350)
    assert admin.locator('.chart').is_visible()
    member=page("Member",390)
    click(member,"My QR pass")
    code=member.locator("code").inner_text()
    frame=Image.open(BytesIO(member.locator("svg.qr").screenshot())).convert("RGB")
    assert zxingcpp.read_barcode(frame).text==code
    click(member,"Close")
    click(member,"Classes")
    click(member,"Join waitlist")
    member.get_by_text("Waiting",exact=True).wait_for()
    staff=page("Staff",1100)
    click(staff,"Visits")
    if staff.locator('tr').filter(has_text='Maya Brooks').get_by_text("Check out").count():
        staff.locator('tr').filter(has_text='Maya Brooks').get_by_text("Check out").click()
        staff.get_by_text("Checked out",exact=True).wait_for()
    click(staff,"Scan pass")
    staff.locator('[name=code]').fill(code)
    click(staff,"Check in")
    staff.get_by_text('Welcome, Maya Brooks').wait_for()
    trainer=page("Trainer",390)
    click(trainer,"Training")
    click(trainer,"+ Assign")
    trainer.locator('[name=uid]').select_option("4")
    trainer.locator('[name=title]').fill("Mobility test")
    trainer.locator('textarea').fill('Session 1')
    click(trainer,"Save")
    trainer.locator('dialog').wait_for(state="hidden")
    click(member,"Training")
    member.get_by_text("Mobility test").wait_for()
    click(member,"Complete")
    member.get_by_text("Done",exact=True).wait_for()
    click(admin,"+ Member")
    for name,value in dict(name='Browser Test',email='browser@peak.test',password='sample-password').items():
        admin.locator(f'[name={name}]').fill(value)
    click(admin,"Create account")
    click(admin,"Record payment & activate")
    admin.get_by_text('Saved',exact=True).wait_for()
    for tab in ['Members','Billing','Team','Inbox','Account']:
        click(admin,tab)
        admin.wait_for_timeout(150)
        assert admin.locator('section').count()
    for tab in ['Overview','Clubs','Progress','Visits','Classes','Training','Billing','Inbox','Account']:
        click(member,tab)
        member.wait_for_timeout(150)
        assert member.evaluate('document.documentElement.scrollWidth<=innerWidth'),tab
    assert not errors,errors
    browser.close()
    print("Four-role browser smoke passed")
