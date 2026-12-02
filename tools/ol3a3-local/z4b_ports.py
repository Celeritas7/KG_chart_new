"""Z4B-R1 alternate-port native local stack; do not modify or reuse Solitro.

The start/request implementations below are the Z1 methods adapted for the
fixed alternate port contract. Inherited provision, SQL, smoke, container
identity and scoped cleanup are unchanged. No monkeypatches or default-port
fallback. Never connect to a different local gateway with shared dev keys.
"""
import json
import re
import socket
import tomllib
import urllib.error
import urllib.request

from foundation import Local, SOCKET, CLI_VERSION, once, require

API = 'http://127.0.0.1:55321'
APP_PORT = 15300
ORIGIN = 'http://127.0.0.1:15300/'
# Exact active fields of the pinned CLI v2.76.8 init template, including
# inactive analytics/pooler/shadow and inspector settings.
PORT_FIELDS = (
    ('api', 'port', 54321, 55321),
    ('db', 'port', 54322, 55322),
    ('db', 'shadow_port', 54320, 55320),
    ('db.pooler', 'port', 54329, 55329),
    ('studio', 'port', 54323, 55323),
    ('inbucket', 'port', 54324, 55324),
    ('edge_runtime', 'inspector_port', 8083, 18083),
    ('analytics', 'port', 54327, 55327),
)
KG_PORTS = frozenset(new for _, _, _, new in PORT_FIELDS) | {APP_PORT}
DEFAULT_PORTS = frozenset(old for _, _, old, _ in PORT_FIELDS)


def overlay_ports(config):
    expected = tomllib.loads(config)
    result = config
    for section, key, old, new in PORT_FIELDS:
        table = expected
        for part in section.split('.'):
            require(isinstance(table, dict) and part in table,
                    'Missing CLI init section: ' + section)
            table = table[part]
        require(isinstance(table, dict) and table.get(key) == old,
                'Unexpected CLI init port field: ' + section + '.' + key)
        # Match exactly one active assignment in the specific TOML section.
        pattern = (r'(?m)(^\[' + re.escape(section) + r'\]\n'
                   r'(?:(?!^\[)[\s\S])*?^' + key + r' = )' + str(old) + '$')
        result = once(result, pattern, r'\g<1>' + str(new))
        table[key] = new
    require(tomllib.loads(result) == expected, 'Unexpected alternate-port configuration change')
    return result


def require_free_ports():
    # No wildcard listener or change to existing services. Probe both loopbacks;
    # Docker itself is the final binding authority if a race occurs.
    for port in sorted(KG_PORTS):
        for family, host in ((socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::1')):
            if family == socket.AF_INET6 and not socket.has_ipv6:
                continue
            with socket.socket(family, socket.SOCK_STREAM) as probe:
                if family == socket.AF_INET6:
                    probe.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
                try:
                    probe.bind((host, port))
                except OSError:
                    raise RuntimeError('KG reserved loopback port unavailable: ' + str(port)) from None


class PortLocal(Local):
    def verify_bound_port(self, name, service_port, host_port):
        item = json.loads(self.docker('inspect', name).stdout)
        require(len(item) == 1 and item[0]['Name'] == '/' + name
                and item[0]['State']['Running']
                and set(item[0]['NetworkSettings']['Networks']) == {self.network},
                'Unexpected local service identity or network')
        binds = item[0]['NetworkSettings']['Ports'].get(service_port)
        require(binds and any(b['HostIp'] == '127.0.0.1' for b in binds)
                and all(b['HostIp'] in ('127.0.0.1', '::1')
                        and b['HostPort'] == str(host_port) for b in binds),
                'Unexpected local service port mapping')

    def verify_gateway(self):
        self.verify_bound_port('supabase_kong_' + self.project, '8000/tcp', 55321)

    def request(self, method, path, *, key, bearer=None, body=None):
        self.verify_gateway()
        require(path.startswith('/') and not path.startswith('//') and '://' not in path,
                'Only local relative paths accepted')
        headers = {'apikey': key, 'Authorization': 'Bearer ' + (bearer or key),
                   'Accept': 'application/json'}
        data = None
        if body is not None:
            headers['Content-Type'] = 'application/json'
            data = json.dumps(body).encode()
        req = urllib.request.Request(API + path, data=data, headers=headers, method=method)
        try:
            response = self.http.open(req, timeout=20)
        except urllib.error.HTTPError as e:
            response = e
        with response as res:
            raw = res.read(1024 * 1024 + 1)
            require(len(raw) <= 1024 * 1024, 'Unexpected local response size')
            try:
                obj = json.loads(raw) if raw else None
            except (UnicodeError, ValueError):
                obj = None
            return res.status, obj

    def start(self):
        require(SOCKET.is_socket(), 'Linux/WSL local Docker socket required; remote Docker forbidden')
        require(self.cli('--version').stdout.strip() == CLI_VERSION, 'Unreviewed Supabase CLI version')
        self.docker('info', '--format', '{{.ServerVersion}}')
        require_free_ports()
        self.cli('init')
        self.initialized = True
        conf = self.work / 'supabase/config.toml'
        config = conf.read_text()
        config = once(config, r'(?m)^project_id = "[^"]+"$', f'project_id = "{self.project}"')
        config = once(config, r'(?m)^(\[analytics\]\nenabled = )true$', r'\g<1>false')
        config = once(config, r'(?m)^(# If enabled, users need to confirm their email address before signing in\.\nenable_confirmations = )false$', r'\g<1>true')
        config = overlay_ports(config)
        conf.write_text(config)
        c = tomllib.loads(config)
        require(c['project_id'] == self.project and c['db']['major_version'] == 17 and
                c['api']['port'] == 55321 and c['db']['port'] == 55322 and c['auth']['enabled']
                and c['auth']['email']['enable_confirmations'] and not c['auth']['sms']['enable_confirmations']
                and not c['analytics']['enabled']
                and c['edge_runtime']['enabled'] and set(c['api']['schemas']) == {'public', 'graphql_public'},
                'Local configuration mismatch')
        require(not (self.work / 'supabase/.temp/project-ref').exists(), 'Linked project forbidden')
        self.docker('network', 'create', '--driver', 'bridge', '--opt',
                    'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', self.network)
        self.network_created = True
        self.cli('start', '--network-id', self.network, timeout=540)
        # Validate actual service bindings before using any key or SQL.
        network = json.loads(self.docker('network', 'inspect', self.network).stdout)[0]
        require(network['Options'].get('com.docker.network.bridge.host_binding_ipv4') == '127.0.0.1',
                'Loopback network binding missing')
        names = [x['Name'] for x in network['Containers'].values()]
        require(self.db in names and 'supabase_kong_' + self.project in names
                and 'supabase_auth_' + self.project in names and 'supabase_rest_' + self.project in names,
                'Required real local services absent')
        require(all(n.startswith('supabase_') and n.endswith('_'+self.project) for n in names),
                'Unexpected container on isolated network')
        for name in names:
            item = json.loads(self.docker('inspect', name).stdout)[0]
            require(set(item['NetworkSettings']['Networks']) == {self.network},
                    'Unexpected additional service network')
            for binds in item['NetworkSettings']['Ports'].values():
                for binding in binds or []:
                    require(binding['HostIp'] in ('127.0.0.1', '::1')
                            and int(binding['HostPort']) in KG_PORTS,
                            'Service is not on a reserved KG loopback port')
        self.verify_gateway()
        self.verify_bound_port(self.db, '5432/tcp', 55322)
        status = json.loads(self.cli('status', '--network-id', self.network, '-o', 'json').stdout)
        require(status.get('API_URL') in (API, 'http://localhost:55321'), 'Unexpected alternate API URL refused')
        # Legacy JWT keys intentionally match the existing app contract.
        self.anon, self.secret = status.get('ANON_KEY'), status.get('SERVICE_ROLE_KEY')
        require(isinstance(self.anon, str) and self.anon.startswith('eyJ') and
                isinstance(self.secret, str) and self.secret.startswith('eyJ') and self.anon != self.secret,
                'Local legacy API keys unavailable')
        require(self.pg("""SELECT current_database()='postgres' AND
              current_setting('server_version_num')::int BETWEEN 170000 AND 179999 AND
              to_regclass('auth.users') IS NOT NULL AND to_regprocedure('auth.uid()') IS NOT NULL
              AND to_regprocedure('auth.jwt()') IS NOT NULL
              AND to_regclass('public.kg_chart_users') IS NULL
              AND NOT EXISTS(SELECT 1 FROM auth.users);""") == 't',
                'Database is not a fresh native Supabase PG17 instance')
        print('OL3A3_Z4B_R1_STACK_PASS: real local services on reserved KG loopback ports', flush=True)

