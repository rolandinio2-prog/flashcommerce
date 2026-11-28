#!/usr/bin/env python3
"""R3 staging: add the backoffice-web service to compose.json and path routes to fastpay-staging.conf.
Idempotent; prints what it changed. Run as root with the target tag as argv[1]."""
import copy, json, pathlib, re, sys

tag = sys.argv[1]
compose = pathlib.Path('/opt/fastpay/staging-v1/compose.json')
c = json.loads(compose.read_text())
svcs = c['services']
for name in ('api', 'customer', 'customer-web', 'driver'):
    svcs[name]['image'] = re.sub(r':staging-v\d+$', f':{tag}', svcs[name]['image'])
if 'backoffice-web' not in svcs:
    b = copy.deepcopy(svcs['customer-web'])
    b['container_name'] = 'fastpay-staging-backoffice-web-v1'
    b['networks'] = {'backend': {'ipv4_address': '172.30.80.9', 'aliases': []}}
    svcs['backoffice-web'] = b
    print('COMPOSE: added backoffice-web 172.30.80.9')
svcs['backoffice-web']['image'] = f'fastpay/backoffice-web:{tag}'
compose.write_text(json.dumps(c, indent=2))
print('COMPOSE images:', {k: svcs[k]['image'] for k in ('customer', 'customer-web', 'backoffice-web')})

conf = pathlib.Path('/etc/nginx/fastpay-staging.conf')
t = conf.read_text()
if 'staging_backoffice_web' not in t:
    t = t.replace('upstream staging_customer_web { server 172.30.80.8:3000; keepalive 8; }',
                  'upstream staging_customer_web { server 172.30.80.8:3000; keepalive 8; }\n'
                  'upstream staging_backoffice_web { server 172.30.80.9:3000; keepalive 8; }', 1)
    proxy = '''  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $connection_upgrade;
  proxy_read_timeout 300s; proxy_send_timeout 300s; proxy_buffering off;'''
    routes = f''' # R3: the backoffice app (Ops, Admin, Delivery, platform console) by path; the store gets the rest.
 location ~ ^/(ops|admin|platform|tracking)(/|$) {{
{proxy}
  proxy_pass http://staging_backoffice_web;
 }}
 location ^~ /_bo/ {{
{proxy}
  proxy_pass http://staging_backoffice_web/;
 }}
'''
    head, sep, rest = t.partition('server_name staging.fastpay.com.bo;')
    assert sep, 'staging server block not found'
    i = rest.index(' location / {')
    t = head + sep + rest[:i] + routes + rest[i:]
    conf.write_text(t)
    print('NGINX: added backoffice routes to staging.fastpay.com.bo')
