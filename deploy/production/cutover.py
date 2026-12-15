#!/usr/bin/env python3
"""FastPay production cutover, reusable: everything release-specific lives in a JSON file.

Usage (as root):  cutover.py <release.json> --dry-run   -> preflight + backup + prepare, NO production change
                  cutover.py <release.json> --execute   -> migrations + cutover + public verification

release.json: {"tag": "prod-sNN-YYYYMMDD-v1", "commit": "abc1234", "deploy": "/opt/fastpay/production-sNN-YYYYMMDD-v1",
  "backup": "/var/backups/fastpay/PROD_SNN_YYYYMMDD_V1", "migrations": [["version", "name"]], "migrationCount": 65,
  "apps": [{"svc": "api", "old": "fastpay-api-prod-sMM-v1", "new": "fastpay-api-prod-sNN-v1", "compose": "/opt/.../api-compose.json"}]}
Web apps are checked for their R3 route split (customer = store build, backoffice = backoffice build).

Never deletes containers, images, volumes or networks. Previous containers are kept STOPPED for rollback.
"""
import copy, http.client, json, pathlib, re, subprocess, sys, time

CFG = json.loads(pathlib.Path(sys.argv[1]).read_text()) if len(sys.argv) > 2 else {}
TAG = CFG.get("tag", ""); COMMIT = CFG.get("commit", "")
RELEASE = pathlib.Path("/opt/fastpay/releases/" + TAG)
DEPLOY = pathlib.Path(CFG.get("deploy", "/nonexistent")); BACKUP = pathlib.Path(CFG.get("backup", "/nonexistent"))
DB = "fastpay-postgres-prod-v1"
MIGRATIONS = [tuple(m) for m in CFG.get("migrations", [])]
MIGRATION_COUNT = CFG.get("migrationCount", 0)
APPS = CFG.get("apps", [])
NAME = TAG.rsplit("-", 2)[0] if TAG else ""  # prod-sNN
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
                 ('api.fastpay.com.bo', '/api/v1/driver/push-devices', 404),  # POST-only route: GET is 404 before and after
                 ('api.fastpay.com.bo', '/api/v1/driver/notices', 401),
                 # No check names a real store: production data can be emptied without breaking a release.
                 ('api.fastpay.com.bo', '/api/v1/catalog/services?tenant=NADIE&branch=X', 404),
                 ('app.fastpay.com.bo', '/tiendas', 200),
                 ('api.fastpay.com.bo', '/api/v1/catalog/stores', 200),
                 ('app.fastpay.com.bo', '/.well-known/assetlinks.json', 200)]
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
    # Both web bundles must target production, and each must carry only its own areas (R3 split).
    split = {'customer': ({'(tienda)'}, {'(backoffice)', '(delivery)', '(platform)'}),
             'backoffice': ({'(backoffice)'}, {'(tienda)'})}
    expect = {k: v for k, v in split.items() if any(a['svc'] == k for a in APPS)}
    for app, (must, mustnt) in expect.items():
        out = run(['docker', 'run', '--rm', '--network', 'none', '--entrypoint', 'sh', f'fastpay/{app}:{TAG}', '-c',
                   r"grep -rlE 'staging(-driver)?.fastpay.com.bo|localhost:1?8000|127.0.0.1' .next/static | wc -l; ls .next/server/app"]).split()
        assert out[0] == '0', f'{app} bundle target check failed {out[0]}'
        routes = set(out[1:])
        assert must <= routes and not (mustnt & routes), f'{app} routes {sorted(routes)}'
    n = migrations(); assert n in (MIGRATION_COUNT - len(MIGRATIONS), MIGRATION_COUNT), f'unexpected migration count {n}'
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
        cfg = {'name': f"fastpay-production-{NAME.removeprefix('prod-')}-{a['svc']}-v1", 'services': {a['svc']: svc}, 'networks': src['networks']}
        path = DEPLOY / f"{a['svc']}-compose.json"; path.write_text(json.dumps(cfg, indent=2)); path.chmod(0o600)
        new = json.loads(run(['docker', 'compose', '-f', str(path), 'config', '--format', 'json']))['services'][a['svc']]
        old = json.loads(run(['docker', 'compose', '-f', a['compose'], 'config', '--format', 'json']))['services'][a['svc']]
        expected = copy.deepcopy(old); expected.update(image=a['image'], container_name=a['new'], restart='no')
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
        # Migrations run as postgres so their objects are owned like the rest of the schema. The realtime
        # schema belongs to supabase_realtime_admin, which postgres cannot alter («must be owner of table
        # messages»): a migration that touches realtime.* runs as supabase_admin instead.
        as_admin = re.search(r'\b(on|alter table|policy\s+\w+\s+on)\s+realtime\.', sql, re.I) is not None
        role, reset = ('', '\n') if as_admin else ('set local role postgres;\n', '\nreset role;\n')
        psql('begin;\n' + role + sql + reset +
             f"insert into supabase_migrations.schema_migrations(version,name,statements) values ('{version}','{name}','{{}}');\ncommit;\n")
        emit(f'MIGRATION_{version}=PASS' + (' AS_SUPABASE_ADMIN' if as_admin else ''))
    assert migrations() == MIGRATION_COUNT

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
    mode = sys.argv[2] if len(sys.argv) > 2 else ''
    assert mode in ('--dry-run', '--execute'), 'usage: cutover.py <release.json> --dry-run|--execute'
    assert TAG and COMMIT and APPS and MIGRATION_COUNT, 'incomplete release.json'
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
        m = re.search(r'/_bo/_next/static/[^"]+?\.js(?=")', html); assert m, 'ops not served by the backoffice build'
        assert http_status('ops.fastpay.com.bo', m.group(0)) == 200, 'backoffice asset not served'
        # M1: the driver app origin gets CORS on the API.
        c = http.client.HTTPConnection('127.0.0.1', 80, timeout=20)
        c.request('OPTIONS', '/api/v1/driver/auth/login', headers={'Host': 'api.fastpay.com.bo', 'X-Forwarded-Proto': 'https', 'Origin': APP_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type'})
        r = c.getresponse(); allow = r.getheader('Access-Control-Allow-Origin'); r.read(); c.close()
        assert allow == APP_ORIGIN, f'app CORS missing ({allow})'
        # M2: push is on (FCM) in the new api, without printing any value.
        api = next((a for a in APPS if a['svc'] == 'api'), None)
        if api:
            prov = run(['docker', 'exec', api['new'], 'node', '-e', 'const e=process.env;process.stdout.write([e.FLASH_PUSH_PROVIDER,e.FLASH_DOMAIN_PROVIDER,String((e.FCM_PRIVATE_KEY||"").length>100)].join(":"))'])
            assert prov == 'fcm:cloudflare:true', f'api env {prov}'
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
