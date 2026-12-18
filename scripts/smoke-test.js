#!/usr/bin/env node
const { randomUUID } = require('node:crypto')
const assert = require('node:assert/strict')
const origin = process.env.SMOKE_API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'

async function request(path, status, body, token) {
  const headers = body ? {'Content-Type': 'application/json'} : {}
  if (token) headers.Authorization = 'Bearer ' + token
  const response = await fetch(origin.replace(/\/$/, '') + path, {
    method: body ? 'POST' : 'GET', headers, body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  })
  assert.equal(response.status, status, path + ' returned ' + response.status)
  return response.json()
}

async function smoke() {
  const account = {email: 'smoke+' + randomUUID() + '@example.com', password: 'Test!' + randomUUID()}
  await request('/auth/register', 201, {...account, firstName:'Smoke', lastName:'Test'})
  const {accessToken} = await request('/auth/login', 200, account)
  assert.ok(accessToken, 'Missing access token')
  const {user} = await request('/me', 200, undefined, accessToken)
  assert.ok(user?.email === account.email, 'Unexpected signed-in account')
  console.log('Registration, login and identity verified.')
}
smoke().catch(error => { console.error(error.message); process.exitCode = 1 })
