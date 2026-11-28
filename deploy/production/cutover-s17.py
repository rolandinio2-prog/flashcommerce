#!/usr/bin/env python3
"""FastPay production release S17 (repo main @ 5c81cd4) — R3: the web is split into two deployables.

  store       fastpay/customer:<TAG>   (FLASH_APP_TARGET=store)      172.30.72.4  — replaces S16 customer
  backoffice  fastpay/backoffice:<TAG> (FLASH_APP_TARGET=backoffice) 172.30.72.8  — NEW container

nginx routes by path on app/ops/admin/q.fastpay.com.bo: /ops, /admin, /platform, /tracking and /_bo/ (assets,
prefix stripped) go to the backoffice, everything else to the store. Store subdomains are unchanged (they already
block /ops, /admin and /platform). No database migration; the API and the driver app are unchanged.

Order (each step reversible): start backoffice and wait healthy -> nginx routes (nginx -t, reload) -> switch the
customer container to the store-only image -> public checks (incl. a /_bo asset from /ops, which only the
backoffice build references). On any failure: restore nginx.conf and reload, stop the new containers, restart S16.

Usage (as root):  cutover-s17.py --dry-run | --execute
Never deletes containers, images, volumes or networks. Previous containers are kept STOPPED for rollback.
"""
import copy, http.client, json, pathlib, re, subprocess, sys, time

TAG = 'prod-s17-20261128-v1'
COMMIT = '5c81cd4'
RELEASE = pathlib.Path('/opt/fastpay/releases/' + TAG)
S16 = '/opt/fastpay/production-s16-20261128-v1'
DEPLOY = pathlib.Path('/opt/fastpay/production-s17-20261128-v1')
BACKUP = pathlib.Path('/var/backups/fastpay/PROD_S17_20261128_V1')
DB = 'fastpay-postgres-prod-v1'
NGINX = pathlib.Path('/etc/nginx/nginx.conf')
BACKOFFICE_IP = '172.30.72.8'
STORE = {'svc': 'customer', 'old': 'fastpay-customer-prod-s16-v1', 'new': 'fastpay-customer-prod-s17-v1',
         'compose': S16 + '/customer-compose.json', 'image_repo': 'fastpay/customer'}
BACKOFFICE = {'svc': 'backoffice', 'new': 'fastpay-backoffice-prod-s17-v1', 'image_repo': 'fastpay/backoffice'}
PUBLIC_CHECKS = [('app.fastpay.com.bo', '/', 200), ('ops.fastpay.com.bo', '/ops', 200),
                 ('admin.fastpay.com.bo', '/admin', 200), ('admin.fastpay.com.bo', '/platform', 200),
                 ('ops.fastpay.com.bo', '/tracking', 200), ('app.fastpay.com.bo', '/menu/POLLO001/SUC001', 200),
                 ('driver.fastpay.com.bo', '/', 200), ('api.fastpay.com.bo', '/api/v1', 200),
                 ('api.fastpay.com.bo', '/api/v1/ops/orders', 401), ('nadie.fastpay.com.bo', '/ops', 404)]

def emit(msg): print(msg, flush=True)
def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode != 0: raise RuntimeError(f'{cmd[:4]} rc={r.returncode} {r.stderr.strip()[:300]}')
    return r.stdout
def inspect(name): return json.loads(run(['docker', 'inspect', name]))[0]
def exists(name): return subprocess.run(['docker', 'inspect', name], capture_output=True).returncode == 0
def psql(sql):
    return run(['docker', 'exec', '-i', DB, 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1'], input=sql)
def get(host, path):
    c = http.client.HTTPConnection('127.0.0.1', 80, timeout=20)
    c.request('GET', path, headers={'Host': host, 'X-Forwarded-Proto': 'https'})
    r = c.getresponse(); body = r.read(); c.close(); return r.status, body
def wait_healthy(name, seconds=180):
    deadline = time.monotonic() + seconds
    while True:
        st = inspect(name)['State']; h = st.get('Health', {}).get('Status')
        if st['Status'] in ('exited', 'dead') or h == 'unhealthy': raise RuntimeError(f'{name} {st["Status"]}/{h}')
        if st['Running'] and h == 'healthy': return
        if time.monotonic() > deadline: raise RuntimeError(f'{name} health timeout ({h})')
        time.sleep(3)
def image_routes(image):
    return run(['docker', 'run', '--rm', '--network', 'none', '--entrypoint', 'sh', image, '-c', 'ls .next/server/app']).split()

def preflight():
    assert (RELEASE / 'SOURCE_COMMIT').read_text().strip() == COMMIT, 'SOURCE_COMMIT mismatch'
    st = inspect(STORE['old'])['State']
    assert st['Running'] and st.get('Health', {}).get('Status') == 'healthy', STORE['old'] + ' not healthy'
    for x in (STORE, BACKOFFICE):
        assert not exists(x['new']), x['new'] + ' already exists'
        img = json.loads(run(['docker', 'image', 'inspect', f"{x['image_repo']}:{TAG}"]))[0]
        assert img['Config']['User'] == 'node' and img['Architecture'] == 'amd64'
        x['image'] = img['Id']
    store, back = image_routes(STORE['image']), image_routes(BACKOFFICE['image'])
    assert '(tienda)' in store and not {'(backoffice)', '(delivery)', '(platform)'} & set(store), f'store routes {store}'
    assert {'(backoffice)', '(delivery)', '(platform)'} <= set(back) and '(tienda)' not in back, f'backoffice routes {back}'
    for img in (STORE['image'], BACKOFFICE['image']):
        out = run(['docker', 'run', '--rm', '--network', 'none', '--entrypoint', 'sh', img, '-c',
                   "grep -rlE 'staging(-driver)?\\.fastpay\\.com\\.bo|localhost:1?8000|127\\.0\\.0\\.1' .next/static | wc -l"]).split()
        assert out[0] == '0', f'bundle target check failed {out}'
    used = psql('select 1').strip()  # DB reachable
    assert used == '1'
    ips = run(['docker', 'network', 'inspect', 'fastpay-prod-v1-backend', '-f', '{{range .Containers}}{{.IPv4Address}} {{end}}'])
    assert BACKOFFICE_IP + '/' not in ips, f'{BACKOFFICE_IP} already used'
    assert 'fastpay_backoffice' not in NGINX.read_text(), 'nginx already routes the backoffice'
    for host, path, code in PUBLIC_CHECKS[:-4]:
        assert get(host, path)[0] == code, f'baseline {host}{path}'
    emit('PREFLIGHT=PASS')

def backup():
    BACKUP.mkdir(mode=0o700, exist_ok=True)
    run(['/usr/local/sbin/fastpay-db-backup.sh'])
    emit('DB_BACKUP=' + run(['readlink', '/var/backups/fastpay/db-daily/latest']).strip())
    (BACKUP / 'customer-container-before.json').write_text(json.dumps(inspect(STORE['old'])))
    (BACKUP / 'nginx.conf.before').write_text(NGINX.read_text())
    emit(f'NGINX_BACKUP={BACKUP}/nginx.conf.before')

def compose_for(src_path, svc_name, container, image, ip=None, aliases=None, health_path=None):
    src = json.loads(pathlib.Path(src_path).read_text())
    svc = copy.deepcopy(src['services']['customer'])
    svc.update(image=image, container_name=container, restart='no')
    if ip:
        svc['networks'] = {'backend': {'ipv4_address': ip, 'aliases': aliases or []}}
    if health_path:
        test = svc['healthcheck']['test']
        svc['healthcheck']['test'] = [t.replace("127.0.0.1:3000/'", f"127.0.0.1:3000{health_path}'") for t in test]
        assert svc['healthcheck']['test'] != test, 'healthcheck path not replaced'
    return {'name': f'fastpay-production-s17-{svc_name}-v1', 'services': {svc_name: svc}, 'networks': src['networks']}

def prepare():
    DEPLOY.mkdir(mode=0o700, exist_ok=True)
    plans = [
        (STORE, compose_for(STORE['compose'], 'customer', STORE['new'], STORE['image'])),
        (BACKOFFICE, compose_for(STORE['compose'], 'backoffice', BACKOFFICE['new'], BACKOFFICE['image'],
                                 ip=BACKOFFICE_IP, aliases=['backoffice', 'fastpay-backoffice-prod-v1'], health_path='/ops')),
    ]
    for x, cfg in plans:
        path = DEPLOY / f"{x['svc']}-compose.json"; path.write_text(json.dumps(cfg, indent=2)); path.chmod(0o600)
        json.loads(run(['docker', 'compose', '-f', str(path), 'config', '--format', 'json']))
        dry = subprocess.run(['docker', 'compose', '-f', str(path), 'up', '--dry-run', '-d', '--no-build', '--no-recreate', '--pull', 'never', x['svc']], capture_output=True, text=True)
        assert f"Container {x['new']}" in dry.stdout + dry.stderr, x['svc'] + ' DRYRUN_TARGET_MISMATCH'
        x['deploy'] = str(path)
    # The store compose must equal S16 except image/name/restart.
    new = json.loads(run(['docker', 'compose', '-f', STORE['deploy'], 'config', '--format', 'json']))['services']['customer']
    old = json.loads(run(['docker', 'compose', '-f', STORE['compose'], 'config', '--format', 'json']))['services']['customer']
    expected = copy.deepcopy(old); expected.update(image=STORE['image'], container_name=STORE['new'], restart='no')
    assert new == expected, 'store CONFIG_DRIFT'
    emit('COMPOSE_PREPARED=PASS')
    # nginx candidate, validated with a temporary full config before anything changes.
    text = NGINX.read_text()
    proxy = ('proxy_http_version 1.1;\nproxy_set_header Host $host;\nproxy_set_header X-Forwarded-Proto https;\n'
             'proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\nproxy_set_header X-Real-IP $remote_addr;\n'
             'proxy_set_header Upgrade $http_upgrade;\nproxy_set_header Connection $connection_upgrade;\n'
             'proxy_read_timeout 300s;\nproxy_send_timeout 300s;\nproxy_buffering off;\n')
    up_old = 'upstream fastpay_customer { server 172.30.72.4:3000; keepalive 16; }'
    assert up_old in text, 'customer upstream not found'
    text = text.replace(up_old, up_old + f'\nupstream fastpay_backoffice {{ server {BACKOFFICE_IP}:3000; keepalive 16; }}', 1)
    marker = 'server_name app.fastpay.com.bo ops.fastpay.com.bo admin.fastpay.com.bo q.fastpay.com.bo; client_max_body_size 20m; location / {'
    assert marker in text, 'app server block not found'
    routes = ('server_name app.fastpay.com.bo ops.fastpay.com.bo admin.fastpay.com.bo q.fastpay.com.bo; client_max_body_size 20m;\n'
              '# R3 (S17): backoffice by path; the store keeps the rest.\n'
              'location ~ ^/(ops|admin|platform|tracking)(/|$) {\n' + proxy + 'proxy_pass http://fastpay_backoffice;\n}\n'
              'location ^~ /_bo/ {\n' + proxy + 'proxy_pass http://fastpay_backoffice/;\n}\n'
              'location / {')
    text = text.replace(marker, routes, 1)
    candidate = DEPLOY / 'nginx.conf.candidate'; candidate.write_text(text)
    t = subprocess.run(['nginx', '-t', '-c', str(candidate)], capture_output=True, text=True)
    assert 'test is successful' in (t.stdout + t.stderr), 'nginx candidate invalid: ' + (t.stderr.strip()[-300:])
    NGINX_CANDIDATE[0] = text
    emit('NGINX_CANDIDATE=PASS')

NGINX_CANDIDATE = [None]
STATE = {'backoffice_started': False, 'nginx_changed': False, 'store_switched': False}

def up(x):
    run(['docker', 'compose', '-f', x['deploy'], 'up', '-d', '--no-build', '--no-recreate', '--pull', 'never', x['svc']])
    wait_healthy(x['new'])

def rollback(reason):
    emit('ROLLBACK_START reason=' + reason)
    if STATE['store_switched']:
        if exists(STORE['new']): subprocess.run(['docker', 'stop', '--time', '20', STORE['new']], capture_output=True)
        subprocess.run(['docker', 'start', STORE['old']], capture_output=True)
        subprocess.run(['docker', 'update', '--restart=' + STORE.get('policy', 'unless-stopped'), STORE['old']], capture_output=True)
        try: wait_healthy(STORE['old'], 180); emit('ROLLBACK_STORE=PASS')
        except Exception as e: emit(f'ROLLBACK_STORE=FAIL {e}')
    if STATE['nginx_changed']:
        NGINX.write_text((BACKUP / 'nginx.conf.before').read_text())
        ok = subprocess.run(['nginx', '-t'], capture_output=True).returncode == 0 and subprocess.run(['systemctl', 'reload', 'nginx']).returncode == 0
        emit('ROLLBACK_NGINX=' + ('PASS' if ok else 'FAIL'))
    if STATE['backoffice_started'] and exists(BACKOFFICE['new']):
        subprocess.run(['docker', 'stop', '--time', '20', BACKOFFICE['new']], capture_output=True)
        emit('ROLLBACK_BACKOFFICE=STOPPED')

def checks():
    for host, path, code in PUBLIC_CHECKS:
        got = get(host, path)[0]; assert got == code, f'{host}{path} expected {code} got {got}'
    _, html = get('ops.fastpay.com.bo', '/ops')
    m = re.search(rb'/_bo/_next/static/[^"]+\.js', html)
    assert m, 'ops page is not served by the backoffice build'
    assert get('ops.fastpay.com.bo', m.group(0).decode())[0] == 200, 'backoffice asset not served'
    _, home = get('app.fastpay.com.bo', '/')
    assert b'/_bo/' not in home, 'store page served by the backoffice build'
    emit('PUBLIC_CHECKS=PASS')

def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else ''
    assert mode in ('--dry-run', '--execute'), 'use --dry-run or --execute'
    preflight(); backup(); prepare()
    if mode == '--dry-run': emit('DRY_RUN_COMPLETE production unchanged'); return
    try:
        STATE['backoffice_started'] = True; up(BACKOFFICE); emit('BACKOFFICE_UP=PASS')
        STATE['nginx_changed'] = True; NGINX.write_text(NGINX_CANDIDATE[0])
        run(['nginx', '-t']); run(['systemctl', 'reload', 'nginx']); time.sleep(2); emit('NGINX_ROUTES=PASS')
        STORE['policy'] = inspect(STORE['old'])['HostConfig']['RestartPolicy']['Name']
        run(['docker', 'update', '--restart=no', STORE['old']]); run(['docker', 'stop', '--time', '30', STORE['old']])
        STATE['store_switched'] = True; up(STORE); emit('CUTOVER_STORE=PASS')
        checks()
    except Exception as e:
        rollback(f'{type(e).__name__}: {e}'); emit('RESULT=ROLLED_BACK'); sys.exit(2)
    policy = STORE['policy']
    for x in (STORE, BACKOFFICE):
        run(['docker', 'update', '--restart=' + policy, x['new']])
        cfg = json.loads(pathlib.Path(x['deploy']).read_text()); cfg['services'][x['svc']]['restart'] = policy
        pathlib.Path(x['deploy']).write_text(json.dumps(cfg, indent=2))
    emit(f"RESULT=PASS new={STORE['new']},{BACKOFFICE['new']} old_kept_stopped={STORE['old']}")

if __name__ == '__main__':
    main()
