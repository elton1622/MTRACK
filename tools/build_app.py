#!/usr/bin/env python3
"""Builds M Track: the Store runs this on the head unit (mgu-repo.json), `npm run build` runs it on a PC.

It runs the MGU App Kit's own build (kit/tools/build.py). Before that, on a head unit only, it looks in the unit's
own list of interfaces for the signals that carry the recognized speed limit and the limiter's state, and adds them
to the app's signals, read-only (getters and notifications, never a setter or a method), so Diagnostics > Car
signals can show their live values. Which they are differs between cars and firmware versions, so they are found
on the unit, by name, not written down in app.json. They are marked optional, and the kit's build checks every one
against the same list again.

Anything unexpected here (no list, another shape, nothing found): the kit's build alone, as before.

    python3 tools/build_app.py <app id>
    python3 tools/build_app.py --pick <interface list.json>      prints what it would add (tests)
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.environ.get('MTRACK_PROBE_CATALOG', '/etc/oap/someip/someip-interfaces.json')
WHY = "Diagnostics > Car signals: live values of the car's speed-limit and limiter signals"

# names that say it outright; the limiter's and cruise control's; what is never wanted (bulk map data, settings of
# other things that only share a word)
STRONG = re.compile(r'speed.?limit|limit.?info|traffic.?sign|road.?sign|sign.?recogni|limiter|limit.?assist', re.I)
ABBR = re.compile(r'(^|[a-z_])SL[IA]([A-Z_]|$)')
FAMILY = re.compile(r'cruise|speed.?limiter|(^|[a-z_])(DCC|ACC)([A-Z_]|$)|set.?speed', re.I)
NEVER = re.compile(r'NavGraph|Ncap|Tpeg|resourceHandle|Gantry|Charging|SmartAccess', re.I)
# the interfaces most likely to hold what the cluster shows, first
ORDER = ['TrafficSignDisplayControl', 'FASuS', 'CCP', 'TrafficSignRecognition', 'SignRecognitionFrontCamera',
         'SignRecognitionFrontCameraLegacy', 'SettingsDriverAssistanceFunctions']
MAX_IFACES, MAX_PER_IFACE, MAX_MEMBERS, MAX_FAMILY = 12, 16, 60, 8


def strong(name):
    return bool(STRONG.search(name) or ABBR.search(name))


def members(part):
    """A catalog part (fields or events) as {name: definition}."""
    if isinstance(part, dict):
        return part
    return {e.get('name'): e for e in (part or []) if isinstance(e, dict) and isinstance(e.get('name'), str)}


def pick(db, have=()):
    """The read-only signals to add: [{iface, instance, fields: {name: 'r'|'s'|'rs'}, events: [name]}]."""
    interfaces = db.get('interfaces') if isinstance(db, dict) else None
    if not isinstance(interfaces, dict):
        return []
    instance_ids = db.get('instanceIDs') if isinstance(db.get('instanceIDs'), dict) else {}
    found, family = [], 0
    for iface in sorted(interfaces):
        unit = interfaces[iface]
        if iface in have or not isinstance(unit, dict):
            continue
        last = iface.split('.')[-1]
        whole = strong(last)
        fields, events = {}, []
        for name, f in sorted(members(unit.get('fields')).items()):
            if NEVER.search(name) or not isinstance(f, dict):
                continue
            fam = bool(FAMILY.search(name))
            if not (whole or strong(name) or (fam and family < MAX_FAMILY)):
                continue
            access = ('r' if f.get('getter') else '') + ('s' if f.get('notifier') else '')
            if not access or len(fields) + len(events) >= MAX_PER_IFACE:
                continue
            fields[name] = access
            family += 1 if fam and not (whole or strong(name)) else 0
        for name in sorted(members(unit.get('events'))):
            if NEVER.search(name) or not (whole or strong(name)) or len(fields) + len(events) >= MAX_PER_IFACE:
                continue
            events.append(name)
        if not fields and not events:
            continue
        ids = instance_ids.get(iface)
        names = sorted(ids) if isinstance(ids, dict) and ids else []
        if not names:
            continue
        found.append({'iface': iface, 'instance': '1' if '1' in names else names[0], 'fields': fields, 'events': events})
    rank = lambda t: (ORDER.index(t['iface'].split('.')[-1]) if t['iface'].split('.')[-1] in ORDER else len(ORDER), t['iface'])
    found.sort(key=rank)
    out, total = [], 0
    for t in found[:MAX_IFACES]:
        n = len(t['fields']) + len(t['events'])
        if total + n > MAX_MEMBERS:
            break
        out.append(t)
        total += n
    return out


def add_to(spec, targets):
    """The targets as optional entries of an app.json's signals (in place)."""
    signals = spec.setdefault('signals', {})
    for t in targets:
        entry = dict(t['fields'])
        if t['events']:
            entry['_broadcasts'] = list(t['events'])
        entry['_instances'] = t['instance']
        entry['_optional'] = WHY
        signals[t['iface']] = entry
    return spec


def prepare(app_id):
    """On a head unit: the car's speed-limit signals into the app's copy. Returns how many were added."""
    if not os.path.isfile(CATALOG):
        return 0
    adir = os.path.join(ROOT, 'apps', app_id)
    manifest, module = os.path.join(adir, 'app.json'), os.path.join(adir, 'mt_probe_targets.js')
    with open(manifest, encoding='utf-8') as f:
        original = f.read()
    try:
        with open(CATALOG, encoding='utf-8') as f:
            db = json.load(f)
        spec = json.loads(original)
        targets = pick(db, have=set(spec.get('signals', {})))
        if not targets:
            return 0
        add_to(spec, targets)
        with open(module, 'w', encoding='utf-8', newline='\n') as f:
            f.write("'use strict';\n// written by tools/build_app.py on this head unit: the car's speed-limit and limiter signals, read-only\n"
                    'module.exports = ' + json.dumps(targets, indent=1) + ';\n')
        with open(manifest, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(spec, f, indent=2, ensure_ascii=False)
        return sum(len(t['fields']) + len(t['events']) for t in targets)
    except Exception as e:   # the app builds without them
        with open(manifest, 'w', encoding='utf-8', newline='\n') as f:
            f.write(original)
        with open(module, 'w', encoding='utf-8', newline='\n') as f:
            f.write("'use strict';\nmodule.exports = [];\n")
        print('car signals not added: %s' % e)
        return 0


def main(argv):
    if len(argv) == 2 and argv[0] == '--pick':
        with open(argv[1], encoding='utf-8') as f:
            targets = pick(json.load(f))
        print(json.dumps({'targets': targets, 'signals': add_to({}, targets)['signals']}))
        return 0
    for app_id in [a for a in argv if not a.startswith('-')]:
        if os.path.isfile(os.path.join(ROOT, 'apps', app_id, 'app.json')):
            n = prepare(app_id)
            if n:
                print("%s: %d of this unit's speed-limit and limiter signals added, read-only" % (app_id, n))
    return subprocess.call([sys.executable, os.path.join(ROOT, 'kit', 'tools', 'build.py')] + argv, cwd=ROOT)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
