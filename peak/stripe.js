const crypto = require('node:crypto');
function verify(raw, header, secret) {
  const parts = String(header).split(',');
  const t = parts.find(x => x.startsWith('t='))?.slice(2);
  if (!t || !/^\d+$/.test(t) || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(t + '.' + raw).digest();
  return parts.some(x => /^v1=[a-f0-9]{64}$/.test(x) && crypto.timingSafeEqual(Buffer.from(x.slice(3), 'hex'), expected));
}
function billing({
  one,
  run,
  atomic,
  check,
  notify,
  user,
  preference,
  demo
}) {
  const {
    STRIPE_SECRET_KEY: key,
    STRIPE_WEBHOOK_SECRET: secret,
    APP_URL: url
  } = process.env;
  const enabled = !demo && !!(key && secret && url);
  const prices = enabled && process.env.STRIPE_PRICES ? JSON.parse(process.env.STRIPE_PRICES) : null;
  if (prices && (typeof prices !== 'object' || Array.isArray(prices) ||
      !Object.values(prices).every(id => /^price_[A-Za-z0-9]+$/.test(id)) ||
      new Set(Object.values(prices)).size !== Object.keys(prices).length)) {
    throw Error('Provide one unique Stripe Price ID per plan.');
  }
  async function request(path, fields, idempotency) {
    const headers = {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/x-www-form-urlencoded'
    };
    if (idempotency) headers['Idempotency-Key'] = idempotency;
    const result = await fetch('https://api.stripe.com/v1/' + path, {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(10000)
    });
    check(result.ok, 'Billing provider unavailable. Check Stripe settings.', 502);
    return result.json();
  }
  async function redirect(u, action, body) {
    check(enabled, 'Stripe is not configured.', 503);
    check(u.role === 'Member', 'Members only.', 403);
    let account = await one('SELECT * FROM customers WHERE uid=?', u.id);
    if (action === 'portal') {
      check(account, 'No billing account.');
      const session = await request('billing_portal/sessions', {
        customer: account.customer,
        return_url: url
      });
      return {
        url: session.url
      };
    }
    check(!account?.subscription, 'Use the billing portal for existing subscriptions.', 409);
    check(!u.expires || u.expires <= Date.now() || u.state === 'Cancelled', 'Wait for your offline term to end.', 409);
    const p = await one('SELECT * FROM plans WHERE name=?', String(body.plan));
    check(p && p.cents>0 && [30, 365].includes(p.days), 'Select a monthly or annual plan.');
    if (prices) check(Object.hasOwn(prices,p.name), 'This plan has no configured Stripe price.');
    if (!account) {
      const customer = await request('customers', {
        email: u.email,
        'metadata[peak_uid]': u.id
      }, 'peak-account-' + u.id + '-' + crypto.createHash('sha256').update(url + u.email).digest('hex'));(await run('INSERT INTO customers(uid,customer,status) VALUES(?,?,?) ON CONFLICT(uid) DO NOTHING', u.id, customer.id, 'pending'));
      account = await one('SELECT * FROM customers WHERE uid=?', u.id);
    }
    const params = {
      mode: 'subscription',
      customer: account.customer,
      success_url: url,
      cancel_url: url,
      'line_items[0][quantity]': 1,
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': p.cents,
      'line_items[0][price_data][product_data][name]': p.name,
      'line_items[0][price_data][recurring][interval]': p.days === 30 ? 'month' : 'year',
      'subscription_data[metadata][peak_plan]': p.name,
      'subscription_data[metadata][peak_club]': (await preference(u.id)).club
    };
    if (prices) {
      for (const k of Object.keys(params)) if (k.includes('[price_data]')) delete params[k];
      params['line_items[0][price]'] = prices[p.name];
    }
    const digest = crypto.createHash('sha256').update(JSON.stringify(params)).digest('hex');
    const session = await request('checkout/sessions', params, 'peak-session-' + digest + '-' + Math.floor(Date.now() / 86400000));
    return {
      url: session.url
    };
  }
  async function webhook(raw, header) {
    check(enabled && verify(raw, header, secret), 'Invalid signature.', 400);
    const event = JSON.parse(raw),
      o = event.data.object;
    if (!['invoice.paid', 'invoice.payment_failed', 'customer.subscription.deleted'].includes(event.type)) return {};
    return await atomic(async () => {
      if (await one('SELECT event FROM events WHERE event=?', event.id)) return {};
      const account = await one('SELECT * FROM customers WHERE customer=?', o.customer);
      if (!account) return {};
      const uid = account.uid;
      const info = o.parent?.subscription_details || o.subscription_details;
      const sub = info?.subscription || o.subscription || o.id;
      if (event.type === 'customer.subscription.deleted') {
        if (sub === account.subscription) {
          (await run("UPDATE customers SET subscription=NULL,status='ended' WHERE uid=?", uid));(await notify(uid, 'Auto-renewal has ended. Your paid term remains available.'));
        }
      } else if (event.type === 'invoice.payment_failed') {
        if (sub === account.subscription &&
            !(await one('SELECT receipt FROM invoices WHERE invoice=?', o.id))) {
          const cents=o.currency==='usd'&&Number.isSafeInteger(o.amount_remaining)&&o.amount_remaining>=0?o.amount_remaining:null
          await run('INSERT INTO amounts_due(invoice,uid,club,cents,updated) VALUES(?,?,?,?,?) ON CONFLICT(invoice) DO UPDATE SET cents=excluded.cents,updated=excluded.updated WHERE amounts_due.updated<=excluded.updated',
            o.id,uid,Number(info?.metadata?.peak_club)||1,cents,event.created)
          if(account.status!=='past_due'){
            await run("UPDATE customers SET status='past_due' WHERE uid=?",uid);
            await notify(uid, 'Payment failed. Update your billing details in the portal.');
          }
        }
      } else {
        const lines=o.lines?.data||[];
        const line=lines[0];
        const price=line?.pricing?.price_details?.price || line?.price?.id;
        let plan=info?.metadata?.peak_plan;
        if(prices){
          check(lines.length===1 && !o.lines.has_more && !line.proration && !line.parent?.subscription_item_details?.proration,
            'Reconcile multi-line or prorated invoice in Stripe.',409);
          plan=Object.keys(prices).find(name=>prices[name]===price);
          check(plan && await one('SELECT name FROM plans WHERE name=?',plan),'Unrecognized Stripe price.',409);
        }
        if (!plan || (await one('SELECT receipt FROM invoices WHERE invoice=?', o.id))) return {};
        const end = line?.period?.end * 1000;
        check(o.status === 'paid' && o.currency === 'usd' && Number.isSafeInteger(o.amount_paid) && o.amount_paid > 0 && Number.isSafeInteger(end) && String(sub).startsWith('sub_'), 'Unexpected invoice.');
        check(!account.subscription || account.subscription === sub, 'Subscription conflict.', 409);
        const m = await user(uid);
        const receipt = (await run('INSERT INTO ledger(club,uid,plan,cents,paid,prior,oldplan,oldstate) VALUES(?,?,?,?,?,?,?,?)', Number(info.metadata.peak_club) || 1, uid, plan, o.amount_paid, (o.status_transitions?.paid_at || event.created) * 1000, m.expires, m.plan, m.state));(await run('INSERT INTO invoices VALUES(?,?,?)', o.id, receipt, end));
        await run('DELETE FROM amounts_due WHERE invoice=?',o.id)
        await run('INSERT INTO coverage VALUES(?,?)',receipt,end);
        if (end > Date.now() && (end > m.expires || m.state === 'Cancelled')) {
          (await run("UPDATE customers SET subscription=?,status='active' WHERE uid=?", sub, uid));(await run("UPDATE users SET plan=?,expires=?,state='Active' WHERE id=?", plan, end, uid));(await notify(uid, 'Payment received for ' + plan + '.'));
        }
      }
      if(event.type==='invoice.paid'&&account.subscription===sub){
        const due=await one('SELECT invoice FROM amounts_due WHERE uid=?',uid)
        await run('UPDATE customers SET status=? WHERE uid=?',due?'past_due':'active',uid)
      }
      await run('INSERT INTO events VALUES(?,?)', event.id, Date.now());
      return {};
    });
  }
  return {
    redirect,
    webhook
  };
}
module.exports = {
  billing,
  verify
};
