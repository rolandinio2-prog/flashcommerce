#!/usr/bin/env python3
"""FastPay production release S25 (repo main @ 0bc5a81) — API only: M2 driver push (FCM).

Applies migrations 60 (push_devices, push_messages) and 61 (push_outbox + delivery_assignments trigger).
The new api gets FLASH_PUSH_PROVIDER=fcm and the FCM credentials from a second root-only env file.
Store and backoffice stay on S23, driver web on S8.
A rollback only restores the previous container (api S24); the migrations stay (additive; the trigger only
queues rows for drivers with an ACTIVE device, which only the S25 API registers).

Usage (as root):  cutover-s25.py --dry-run   -> preflight + backup + prepare, NO production change
                  cutover-s25.py --execute   -> migrations + api cutover + public verification

Never deletes containers, images, volumes or networks. Previous containers are kept STOPPED for rollback.
"""
import copy, http.client, json, pathlib, re, subprocess, sys, time

TAG = 'prod-s25-20261201-v1'
COMMIT = '0bc5a81'
RELEASE = pathlib.Path('/opt/fastpay/releases/' + TAG)
S24 = '/opt/fastpay/production-s24-20261201-v1'
DEPLOY = pathlib.Path('/opt/fastpay/production-s25-20261201-v1')
BACKUP = pathlib.Path('/var/backups/fastpay/PROD_S25_20261201_V1')
DB = 'fastpay-postgres-prod-v1'
MIGRATIONS = [('20261207000100', 'push_devices_v1'), ('20261207000200', 'push_assignment_outbox_v1')]
FCM_ENV = '/etc/fastpay/push/fcm-fastpay-f4416.env'
APPS = [
    {'svc': 'api', 'old': 'fastpay-api-prod-s24-v1', 'new': 'fastpay-api-prod-s25-v1', 'compose': S24 + '/api-compose.json'},
]
PUBLIC_CHECKS = [('app.fastpay.com.bo', '/', 200), ('ops.fastpay.com.bo', '/ops', 200),
                 ('admin.fastpay.com.bo', '/admin', 200), ('driver.fastpay.com.bo', '/', 200),
                 ('api.fastpay.com.bo', '/api/v1', 200), ('api.fastpay.com.bo', '/api/v1/ops/orders', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/delivery-monitor/active', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/courier/requests', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/courier/statements', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/courier/cash', 401),
                 ('api.fastpay.com.bo', '/api/v1/platform/tenants', 401),
                 ('api.fastpay.com.bo', '/api/v1/platform/billing/prices', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/branch-configuration/categories', 401),
                 ('api.fastpay.com.bo', '/api/v1/catalog/storefront?subdomain=nadie', 404),
                 ('admin.fastpay.com.bo', '/platform', 200), ('ops.fastpay.com.bo', '/tracking', 200),
                 ('api.fastpay.com.bo', '/api/v1/live/current?tenant=NADIE&branch=X', 404),
                 ('api.fastpay.com.bo', '/api/v1/platform/tenants/00000000-0000-0000-0000-000000000000/commissions', 401),
                 ('api.fastpay.com.bo', '/api/v1/ops/videos', 401),
                 ('app.fastpay.com.bo', '/live/NADIE/X/qr', 200),
                 ('api.fastpay.com.bo', '/api/v1/driver/push-devices', 404)]  # POST-only route: GET is 404 before and after
APP_ORIGIN = 'https://localhost'  # the Capacitor driver app (Android)

def emit(msg): print(msg, flush=True)
def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0: raise RuntimeError(f'{cmd[:4]} rc={r.returncode} {r.stderr.strip()[:300]}')
    return r.stdout
def inspect(name): return json.loads(run(['docker', 'inspect', name]))[0]
def exists(name): return subprocess.run(['docker', 'inspect', name], capture_output=True).returncode == 0
def psql(sql):
    return run(['docker', 'exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], input=sql)
def migrations(): return int(psql('select count(*) from supabase_migrations.schema_migrations').strip())
def http_status(host, path):
    c = http.client.HTTPConnection('127.0.0.1', 80, timeout=20)
    c.request('GET', path, headers={'Host': host, 'X-Forwarded-Proto': 'https'})
    s = c.getresponse().status; c.close(); return s
def wait_healthy(name, seconds=180):
    deadline = time.monotonic() + seconds
    while True:
        st = inspect(name)['State']; h = st.get('Health', {}).get('Status')
        if st['Status'] in ('exited', 'dead') or h == 'unhealthy': raise RuntimeError(f'{name} {st["Status"]}/{h}')
        if st['Running'] and h == 'healthy': return
        if time.monotonic() > deadline: raise RuntimeError(f'{name} health timeout ({h})')
        time.sleep(3)

def preflight():
    assert (RELEASE / 'SOURCE_COMMIT').read_text().strip() == COMMIT, 'SOURCE_COMMIT mismatch'
    for a in APPS:
        st = inspect(a['old'])['State']
        assert st['Running'] and st.get('Health', {}).get('Status') == 'healthy', a['old'] + ' not healthy'
        assert not exists(a['new']), a['new'] + ' already exists'
        img = json.loads(run(['docker', 'image', 'inspect', f"fastpay/{a['svc']}:{TAG}"]))[0]
        assert img['Config']['User'] == 'node' and img['Architecture'] == 'amd64'
        a['image'] = img['Id']
    st = pathlib.Path(FCM_ENV).stat(); assert st.st_uid == 0 and st.st_mode & 0o077 == 0, 'FCM env not root-only'
    names = [l.split('=', 1)[0] for l in pathlib.Path(FCM_ENV).read_text().splitlines() if l.strip()]
    assert names == ['FLASH_PUSH_PROVIDER', 'FCM_PROJECT_ID', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY'], 'FCM env names'
    n = migrations(); assert n in (59, 60, 61), f'unexpected migration count {n}'
    emit(f'MIGRATIONS={n}')
    for host, path, code in PUBLIC_CHECKS: assert http_status(host, path) == code, f'baseline {host}{path}'
    emit('PREFLIGHT=PASS')

def backup():
    BACKUP.mkdir(mode=0o700, exist_ok=True)
    run(['/usr/local/sbin/fastpay-db-backup.sh'])
    emit('DB_BACKUP=' + run(['readlink', '/var/backups/fastpay/db-daily/latest']).strip())
    for a in APPS:
        (BACKUP / f"{a['svc']}-container-before.json").write_text(json.dumps(inspect(a['old'])))

def prepare():
    DEPLOY.mkdir(mode=0o700, exist_ok=True)
    for a in APPS:
        src = json.loads(pathlib.Path(a['compose']).read_text())
        svc = copy.deepcopy(src['services'][a['svc']]); svc.update(image=a['image'], container_name=a['new'], restart='no')
        svc['env_file'] = list(svc['env_file']) + [{'path': FCM_ENV, 'required': True, 'format': 'raw'}]
        cfg = {'name': f"fastpay-production-s25-{a['svc']}-v1", 'services': {a['svc']: svc}, 'networks': src['networks']}
        path = DEPLOY / f"{a['svc']}-compose.json"; path.write_text(json.dumps(cfg, indent=2)); path.chmod(0o600)
        new = json.loads(run(['docker', 'compose', '-f', str(path), 'config', '--format', 'json']))['services'][a['svc']]
        old = json.loads(run(['docker', 'compose', '-f', a['compose'], 'config', '--format', 'json']))['services'][a['svc']]
        expected = copy.deepcopy(old); expected.update(image=a['image'], container_name=a['new'], restart='no')
        fcm = {l.split('=', 1)[0]: l.split('=', 1)[1] for l in pathlib.Path(FCM_ENV).read_text().splitlines() if l.strip()}
        expected['environment'] = {**expected['environment'], **fcm}
        new.pop('env_file', None); expected.pop('env_file', None)
        assert new == expected, a['svc'] + ' CONFIG_DRIFT'
        dry = subprocess.run(['docker', 'compose', '-f', str(path), 'up', '--dry-run', '-d', '--no-build', '--no-recreate', '--pull', 'never', a['svc']], capture_output=True, text=True)
        assert f"Container {a['new']}" in dry.stdout + dry.stderr, a['svc'] + ' DRYRUN_TARGET_MISMATCH'
        a['deploy'] = str(path)
    emit('COMPOSE_PREPARED_IDENTICAL_EXCEPT_IMAGE=PASS')

def migrate():
    for version, name in MIGRATIONS:
        if psql(f"select count(*) from supabase_migrations.schema_migrations where version='{version}'").strip() == '1':
            emit(f'MIGRATION_{version}=ALREADY_APPLIED'); continue
        sql = (RELEASE / f'supabase/migrations/{version}_{name}.sql').read_text()
        psql('begin;\nset local role postgres;\n' + sql + '\nreset role;\n'
             f"insert into supabase_migrations.schema_migrations(version,name,statements) values ('{version}','{name}','{{}}');\ncommit;\n")
        emit(f'MIGRATION_{version}=PASS')
    assert migrations() == 61
    for t in ('push_devices', 'push_messages', 'push_outbox'):
        owner = psql(f"select tableowner from pg_tables where schemaname='public' and tablename='{t}'").strip()
        assert owner == 'postgres', f'{t} owner {owner}'

def switch(a):
    a['policy'] = inspect(a['old'])['HostConfig']['RestartPolicy']['Name']
    run(['docker', 'update', '--restart=no', a['old']]); run(['docker', 'stop', '--time', '30', a['old']])
    a['switched'] = True
    run(['docker', 'compose', '-f', a['deploy'], 'up', '-d', '--no-build', '--no-recreate', '--pull', 'never', a['svc']])
    wait_healthy(a['new']); emit(f"CUTOVER_{a['svc'].upper()}=PASS")

def rollback(reason):
    emit('ROLLBACK_START reason=' + reason)
    for a in reversed(APPS):
        if not a.get('switched'): continue
        if exists(a['new']): subprocess.run(['docker', 'stop', '--time', '20', a['new']], capture_output=True)
        subprocess.run(['docker', 'start', a['old']], capture_output=True)
        subprocess.run(['docker', 'update', '--restart=' + a.get('policy', 'unless-stopped'), a['old']], capture_output=True)
        try: wait_healthy(a['old'], 180); emit(f"ROLLBACK_{a['svc'].upper()}=PASS")
        except Exception as e: emit(f"ROLLBACK_{a['svc'].upper()}=FAIL {e}")

def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    assert mode in ('--dry-run', '--execute'), 'use --dry-run or --execute'
    preflight(); backup(); prepare()
    if mode == '--dry-run': emit('DRY_RUN_COMPLETE production unchanged'); return
    migrate()  # transactional; a failure here leaves production untouched
    try:
        for a in APPS: switch(a)
        for host, path, code in PUBLIC_CHECKS:
            got = http_status(host, path); assert got == code, f'{host}{path} expected {code} got {got}'
        # R3: /ops comes from the backoffice build (assets under /_bo), / from the store build.
        c = http.client.HTTPConnection('127.0.0.1', 80, timeout=20); c.request('GET', '/ops', headers={'Host': 'ops.fastpay.com.bo', 'X-Forwarded-Proto': 'https'})
        html = c.getresponse().read().decode('utf-8', 'replace'); c.close()
        m = re.search(r'/_bo/_next/static/[^"]+.js', html); assert m, 'ops not served by the backoffice build'
        assert http_status('ops.fastpay.com.bo', m.group(0)) == 200, 'backoffice asset not served'
        # M1: the driver app origin gets CORS on the API.
        c = http.client.HTTPConnection('127.0.0.1', 80, timeout=20)
        c.request('OPTIONS', '/api/v1/driver/auth/login', headers={'Host': 'api.fastpay.com.bo', 'X-Forwarded-Proto': 'https', 'Origin': APP_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'})
        r = c.getresponse(); allow = r.getheader('Access-Control-Allow-Origin'); r.read(); c.close()
        assert allow == APP_ORIGIN, f'app CORS missing ({allow})'
        # M2: push is on (FCM) in the new api, without printing any value.
        prov = run(['docker', 'exec', APPS[0]['new'], 'node', '-e', 'process.stdout.write(String(process.env.FLASH_PUSH_PROVIDER)+":"+String((process.env.FCM_PRIVATE_KEY||"").length>100))'])
        assert prov == 'fcm:true', f'push env {prov}'
        emit('PUBLIC_CHECKS=PASS')
    except Exception as e:
        rollback(f'{type(e).__name__}: {e}'); emit('RESULT=ROLLED_BACK'); sys.exit(2)
    for a in APPS:
        run(['docker', 'update', '--restart=' + a['policy'], a['new']])
        cfg = json.loads(pathlib.Path(a['deploy']).read_text()); cfg['services'][a['svc']]['restart'] = a['policy']
        pathlib.Path(a['deploy']).write_text(json.dumps(cfg, indent=2))
    emit('RESULT=PASS new=' + ','.join(a['new'] for a in APPS) + ' old_kept_stopped=' + ','.join(a['old'] for a in APPS))

if __name__ == '__main__':
    main()
