// Creates the development admin. Safe to run again: existing data is left alone.
const PROJECT = 'demo-exama';
const AUTH = `http://emulator:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}`;
const FIRESTORE = `http://emulator:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const { SEED_ADMIN_EMAIL: email, SEED_ADMIN_PASSWORD: password } = process.env;

const request = async (method, url, body) => {
  const response = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`${method} ${url}: ${response.status} ${await response.text()}`);
  return response.json();
};

const { users } = await request('POST', `${AUTH}/accounts:lookup`, { email: [email] });
const uid = users?.[0].localId
  ?? (await request('POST', `${AUTH}/accounts`, { email, password, emailVerified: true })).localId;
await request('PATCH', `${FIRESTORE}/admins/${uid}`, { fields: { email: { stringValue: email } } });

console.log(users ? `Admin ${email} (${uid}) already exists, password unchanged` : `Created admin ${email} (${uid})`);
