#!/usr/bin/env python3
"""Builds M Track: the Store runs this on the head unit (mgu-repo.json), `npm run build` runs it on a PC.

It runs the MGU App Kit's own build (kit/tools/build.py). Before that, on a head unit only, it settles which of the
car's signals this build asks for, so that BMW's app manager accepts the app:

  - app.json "signals" holds only what earlier versions installed with on a car. The kit's build reads nothing else,
    so whatever goes wrong here, the app asks for exactly that.
  - Candidates are app.json "signalsToTry" (signals not yet seen to install on a car) and the car's own speed-limit
    and limiter signals (found in the unit's interface list by name, and by what is in their types): M Track's own
    speed-limit sign and LIM ASSIST are read from three of them (mt_sign.js), Diagnostics > Car signals lists them all.
    A few more that may say whether the limiter is on are read for a car without BMW's own signal for it.
  - The candidates are tried against BMW's own interface generator, the one the app manager runs at install (the
    kit's oapgen/gen.js loads it from the unit's firmware): the app's manifest with them added must generate. All of
    them at once first (a run takes the head unit some 3 s), and only where that is refused in halves, down to the one
    refused. What generates is added to "signals"; what does not is left out and named in mt_probe_targets.js, so
    Diagnostics can say so. A run that gives no answer (too slow, cut off) is no refusal, and adds nothing either.
  - If that trial cannot be run at all, or does not refuse what the app manager refused (0.3.2 added the speed-limit
    signals untried and the update failed: the trial must fail for all of them together too), no candidate is added.

Everything added is read-only (getters and notifications, never a setter or a method) and marked optional.

    python3 tools/build_app.py <app id>
    python3 tools/build_app.py --pick <interface list.json>      prints what it would look for (tests)
    python3 tools/build_app.py --prepare <app folder>            settles that folder's app.json, no build (tests)
"""
import copy
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CATALOG = os.environ.get('MTRACK_PROBE_CATALOG', '/etc/oap/someip/someip-interfaces.json')
GEN = os.environ.get('MTRACK_DRYRUN', os.path.join(ROOT, 'kit', 'tools', 'oapgen', 'gen.js'))
WHY = "Diagnostics > Car signals: live values of the car's speed-limit and limiter signals"
BUDGET_S = 300          # the Store gives a build 10 minutes: the trials take at most half
TRIAL_S, SPARE_S = 60, 10            # one run at most; no new one with less than this left
ORIGINAL = '.app.json.original'       # in the app's folder, from a build that changed app.json (never packed: the kit's build takes .js files and folders)

# names that say it outright; the limiter's and cruise control's; what is never wanted (bulk map data, settings of
# other things that only share a word)
STRONG = re.compile(r'speed.?limit|limit.?info|traffic.?sign|road.?sign|sign.?recogni|limiter|limit.?assist|limit.?speed'
                    r'|tempo.?limit|verkehrs.?zeichen|geschwindigkeits.?(begrenz|limit)', re.I)
ABBR = re.compile(r'(^|[a-z_])SL[IA]([A-Z_]|$)')
FAMILY = re.compile(r'(?i:cruise|speed.?limiter|(^|[^f])set.?speed)|(^|[a-z_])(DCC|ACC)([A-Z_]|$)')
# 0.3.2's own (settle's check needs what it asked for): they took Acceleration, UserAccounts and OffsetSpeed for ACC and
# set speed too
STRONG_032 = re.compile(r'speed.?limit|limit.?info|traffic.?sign|road.?sign|sign.?recogni|limiter|limit.?assist', re.I)
FAMILY_032 = re.compile(r'cruise|speed.?limiter|(^|[a-z_])(DCC|ACC)([A-Z_]|$)|set.?speed', re.I)
# what may say the limiter's state on a car without BMW's own signal for it (mt_members.js has the same)
ABOUT = re.compile(r'limiter|cruise|tempomat|limit.?assist|(request|target|desired|wunsch|soll|(^|[^f])set)(ed)?_?(speed|geschwindigkeit)'
                   r'|speed_?(target|setpoint|request)|longitudinal(?!.*(accel|beschl))|laengs(?!.*beschl)', re.I)
ABOUT_WORD = re.compile(r'(^|[a-z0-9_])(SLD|SLA|LIM|FGR|GRA|XCC|ACC|DCC|HDC)(?=[A-Z][a-z]|[_\d]|$)|^(sld|sla|lim|fgr|xcc|acc|dcc|hdc)(?=[A-Z_\d]|$)')
ABOUT_NOT = re.compile(r'NavGraph|Ncap|Tpeg|Gantry|Charging|SmartAccess|Account|Accel', re.I)
NEVER = re.compile(r'NavGraph|Ncap|Tpeg|resourceHandle|Gantry|Charging|SmartAccess', re.I)
# the interfaces most likely to hold what the cluster shows, first
ORDER = ['TrafficSignDisplayControl', 'FASuS', 'CCP', 'TrafficSignRecognition', 'SignRecognitionFrontCamera',
         'SignRecognitionFrontCameraLegacy', 'SettingsDriverAssistanceFunctions', 'DisplayDataServer']
# what M Track draws its sign and LIM ASSIST from: tried first here, and first in the list the app subscribes to
NEEDED = ['TrafficSignRecognition', 'TrafficSignDisplayControl', 'DisplayDataServer']
MAX_IFACES, MAX_PER_IFACE, MAX_MEMBERS, MAX_FAMILY = 12, 16, 60, 8
MAX_INSIDE_IFACES, MAX_INSIDE = 8, 3        # found by what is in a signal's type: so many interfaces, so many signals of each
MAX_ABOUT_IFACES, MAX_ABOUT = 8, 4          # about the limiter: so many interfaces more, so many signals of each


def strong(name, as_032=False):
    return bool((STRONG_032 if as_032 else STRONG).search(name) or ABBR.search(name))


def about(name):
    """Whether a name is about the limiter or the cruise control."""
    return bool((ABOUT.search(name) or ABOUT_WORD.search(name)) and not ABOUT_NOT.search(name))


def says_limit(ref, datatypes, memo, depth=0, names=strong):
    """Whether a type has a member that names a speed limit or a sign (typedefs, arrays, extended structs followed)."""
    if not isinstance(ref, str) or depth > 8:
        return False
    if ref in memo:
        return memo[ref]
    memo[ref] = False                       # a type that holds itself
    d = datatypes.get(ref)
    if isinstance(d, dict):
        parts = [m for m in (d.get('members') or []) if isinstance(m, dict)]
        memo[ref] = any(names(str(m.get('name', ''))) for m in parts) or any(
            says_limit(r, datatypes, memo, depth + 1, names)
            for r in [m.get('dataRef') for m in parts] + [d.get(k) for k in ('extends', 'dataRef', 'elementDataRef', 'valueDataRef')])
    return memo[ref]


def inside(f, datatypes, memo, names=strong):
    """says_limit for a field (its dataRef) or an event (its outputs)."""
    if not isinstance(f, dict):
        return False
    outs = [m for m in (f.get('outputs') or []) if isinstance(m, dict)] if isinstance(f.get('outputs'), list) else []
    return says_limit(f.get('dataRef'), datatypes, memo, 0, names) or any(
        names(str(m.get('name', ''))) or says_limit(m.get('dataRef'), datatypes, memo, 0, names) for m in outs)


def members(part):
    """A catalog part (fields or events) as {name: definition}."""
    if isinstance(part, dict):
        return part
    return {e.get('name'): e for e in (part or []) if isinstance(e, dict) and isinstance(e.get('name'), str)}


def usable(x):
    """Whether a getter is there to use: the list also has getters without an id, or id 0 (the driver-assistance
    settings on the G21), and BMW's generator refuses an app that asks to read one ("Requested read ... but no getter available")."""
    return bool(x) and (not isinstance(x, dict) or bool(x.get('id')))


def pick(db, have=(), as_032=False):
    """The car's speed-limit signals to look at: [{iface, instance, others, fields: {name: 'r'|'s'|'rs'}, events: [name]}],
    by their names, then a few more by what is in their types. others: the interface's further instances.
    as_032: what 0.3.2 asked for, for the trial's own check (settle): settings and unusable getters too."""
    interfaces = db.get('interfaces') if isinstance(db, dict) else None
    if not isinstance(interfaces, dict):
        return []
    instance_ids = db.get('instanceIDs') if isinstance(db.get('instanceIDs'), dict) else {}
    datatypes = db.get('datatypes') if isinstance(db.get('datatypes'), dict) else {}
    found, family, memo, family_re = [], 0, {}, FAMILY_032 if as_032 else FAMILY
    for iface in sorted(interfaces):
        unit = interfaces[iface]
        if iface in have or not isinstance(unit, dict):
            continue
        last = iface.split('.')[-1]
        whole = strong(last, as_032)
        fields, events, within = {}, [], []
        for name, f in sorted(members(unit.get('fields')).items()):
            if NEVER.search(name) or not isinstance(f, dict) or (name.startswith('setting') and not as_032):
                continue
            fam = bool(family_re.search(name))
            if not (whole or strong(name, as_032) or (fam and family < MAX_FAMILY)):
                if not as_032 and len(within) < MAX_INSIDE and inside(f, datatypes, memo):
                    within.append(name)
                continue
            access = ('r' if (f.get('getter') if as_032 else usable(f.get('getter'))) else '') + ('s' if f.get('notifier') else '')
            if not access or len(fields) + len(events) >= MAX_PER_IFACE:
                continue
            fields[name] = access
            family += 1 if fam and not (whole or strong(name, as_032)) else 0
        by_name = bool(fields)
        for name, f in sorted(members(unit.get('events')).items()):
            if NEVER.search(name) or len(fields) + len(events) >= MAX_PER_IFACE:
                continue
            if whole or strong(name, as_032):
                by_name = True
            elif as_032 or len(within) >= MAX_INSIDE or not inside(f, datatypes, memo):
                continue
            else:
                within.append(name)
            events.append(name)
        for name in within:
            f = members(unit.get('fields')).get(name)
            access = ('r' if usable(f.get('getter')) else '') + ('s' if f.get('notifier') else '') if isinstance(f, dict) else ''
            if access and name not in events and len(fields) + len(events) < MAX_PER_IFACE:
                fields[name] = access
        if not fields and not events:
            continue
        ids = instance_ids.get(iface)
        names = sorted(ids) if isinstance(ids, dict) and ids else []
        if not names:
            continue
        first = '1' if '1' in names else names[0]
        found.append({'iface': iface, 'instance': first, 'others': [n for n in names if n != first][:6], 'fields': fields, 'events': events, 'by_name': by_name})
    rank = lambda t: (ORDER.index(t['iface'].split('.')[-1]) if t['iface'].split('.')[-1] in ORDER else len(ORDER), t['iface'])
    found.sort(key=rank)
    out, total = [], 0
    for t in [t for t in found if t['by_name']][:MAX_IFACES] + [t for t in found if not t['by_name']][:MAX_INSIDE_IFACES]:
        n = len(t['fields']) + len(t['events'])
        if total + n > MAX_MEMBERS:
            break
        del t['by_name']
        out.append(t)
        total += n
    needed = lambda t: NEEDED.index(t['iface'].split('.')[-1]) if t['iface'].split('.')[-1] in NEEDED else len(NEEDED)
    return out if as_032 else sorted(out, key=needed)


def pick_about(db, have, targets):
    """More of the car's signals, in the form of pick's: those that may say whether the limiter is on, by their names or by
    what is in their types, for a car on which no signal is known to say it. Those of an interface in targets are added
    to it. Where the display data has BMW's own symbol for the limiter (ldmSym, as on the G21), only these: M Track reads
    the state from that, and FASuS's own words for it are there to compare."""
    interfaces = db.get('interfaces') if isinstance(db, dict) else None
    if not isinstance(interfaces, dict):
        return []
    ids = db.get('instanceIDs') if isinstance(db.get('instanceIDs'), dict) else {}
    datatypes = db.get('datatypes') if isinstance(db.get('datatypes'), dict) else {}
    said = any(inside(members(interfaces[t['iface']].get('fields')).get(n), datatypes, {}, lambda name: name == 'ldmSym') for t in targets for n in t['fields'])
    found, memo, picked = [], {}, dict((t['iface'], t) for t in targets)
    for iface in sorted(interfaces):
        names = sorted(ids[iface]) if isinstance(ids.get(iface), dict) else []
        if iface in have or not isinstance(interfaces[iface], dict) or not names or (said and iface not in picked):
            continue
        whole, hits, there = about(iface.split('.')[-1]), [], picked.get(iface, {'fields': {}, 'events': []})
        for part in ('fields', 'events'):
            for name, f in sorted(members(interfaces[iface].get(part)).items()):
                if NEVER.search(name) or name.startswith('setting') or not isinstance(f, dict) or name in there[part]:
                    continue
                by_name = whole or about(name)
                if not by_name and not inside(f, datatypes, memo, about):
                    continue
                access = '' if part == 'events' else ('r' if usable(f.get('getter')) else '') + ('s' if f.get('notifier') else '')
                if part == 'events' or access:
                    hits.append((0 if by_name else 1, part, name, access))
        hits = sorted(hits)[:MAX_ABOUT]
        if iface in picked:
            for _, part, name, access in hits[:max(0, MAX_PER_IFACE - len(there['fields']) - len(there['events']))]:
                if part == 'fields':
                    there['fields'][name] = access
                else:
                    there['events'].append(name)
        elif hits:
            first = '1' if '1' in names else names[0]
            found.append((hits[0][0], iface, {'iface': iface, 'instance': first, 'others': [n for n in names if n != first][:6], 'about': True,
                                              'fields': {h[2]: h[3] for h in hits if h[1] == 'fields'}, 'events': [h[2] for h in hits if h[1] == 'events']}))
    return [t for _, _, t in sorted(found, key=lambda x: x[:2])[:MAX_ABOUT_IFACES]]


def entry_of(t):
    """A target as an app.json signals entry."""
    entry = dict(t['fields'])
    if t['events']:
        entry['_broadcasts'] = list(t['events'])
    entry['_instances'] = t['instance']
    entry['_optional'] = WHY
    return entry


def add_to(spec, targets):
    """The targets as optional entries of an app.json's signals (in place)."""
    signals = spec.setdefault('signals', {})
    for t in targets:
        signals[t['iface']] = entry_of(t)
    return spec


def candidates(spec):
    """(the spec with only what earlier versions installed with, [(label, add(spec))]) for app.json "signalsToTry":
    entries like those of "signals", of signals not yet seen to install on a car. A whole interface, or, of an
    interface "signals" already has, its fields one by one. Read-only ones only: a "w" is never tried."""
    base, cands = copy.deepcopy(spec), []
    extra = base.pop('signalsToTry', None)
    signals = base.get('signals', {})
    for iface, entry in (extra.items() if isinstance(extra, dict) else []):
        if not isinstance(entry, dict) or entry.get('_methods'):
            continue
        fields = {k: v for k, v in entry.items() if not k.startswith('_') and isinstance(v, str) and v and not set(v) - set('rs')}
        if iface in signals:
            for field, access in fields.items():
                if field not in signals[iface]:
                    cands.append((iface + '.' + field, (lambda i, f, a: lambda s: s['signals'][i].__setitem__(f, a))(iface, field, access)))
        elif fields:
            whole = dict(fields, **{k: copy.deepcopy(v) for k, v in entry.items() if k in ('_instances', '_optional')})
            whole.setdefault('_optional', 'these signals')
            cands.append((iface, (lambda i, w: lambda s: s['signals'].__setitem__(i, copy.deepcopy(w)))(iface, whole)))
    return base, cands


class Refused(Exception):
    """The generator says no."""


class Unanswered(Exception):
    """The generator did not say: it could not be started, or took too long."""


class Reads:
    """json for the kit's build, with the interface list read once: it is several MB, and every trial needs it."""

    def __init__(self, path, db):
        self.path, self.db = os.path.abspath(path), db

    def __getattr__(self, name):
        return getattr(json, name)

    def load(self, f, *args, **kw):
        return self.db if os.path.abspath(str(getattr(f, 'name', ''))) == self.path else json.load(f, *args, **kw)


class Trial:
    """BMW's interface generator, run on a manifest before the app manager does it at install."""

    def __init__(self, catalog, db):
        self.catalog, self.kit, self.runs, self.t0, self.longest = catalog, None, 0, time.monotonic(), 0
        spec = importlib.util.spec_from_file_location('kit_build', os.path.join(ROOT, 'kit', 'tools', 'build.py'))
        self.kit = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.kit)
        self.kit.json = Reads(catalog, db)
        self.dir = tempfile.mkdtemp(prefix='mt-trial-')

    def left(self):
        return BUDGET_S - (time.monotonic() - self.t0)

    def time_for_more(self):
        """Whether another run would end in time, going by the longest so far."""
        return self.left() > max(SPARE_S, 1.5 * self.longest)

    def run(self, app_spec):
        """Returns when the app's manifest generates; raises Refused (why) or Unanswered (why) when not."""
        s = copy.deepcopy(app_spec)
        manifest = self.kit.manifest_for(s)
        self.kit.fit_to_unit(manifest, copy.deepcopy(app_spec), self.catalog)
        mf, out = os.path.join(self.dir, 'manifest.json'), os.path.join(self.dir, 'out')
        with open(mf, 'w', encoding='utf-8') as f:
            json.dump(manifest, f)
        shutil.rmtree(out, ignore_errors=True)
        self.runs += 1
        t = time.monotonic()
        try:
            r = subprocess.run(['node', GEN, self.catalog, mf, '12239', out], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               timeout=max(1, min(TRIAL_S, self.left())))
        except Exception as e:   # no node, or it hung
            raise Unanswered('the trial did not run: %s' % e)
        finally:
            self.longest = max(self.longest, time.monotonic() - t)
        if r.returncode == 0:
            return
        text = (r.stderr or r.stdout or b'').decode('utf-8', 'replace').strip().splitlines()
        why = next((l.strip() for l in text if 'Error' in l or 'error' in l), text[-1].strip() if text else 'exit %d' % r.returncode)
        if r.returncode < 0:     # ended by a signal (out of memory, say): no answer either
            raise Unanswered('the trial was cut off (%s)' % why[:120])
        raise Refused(why[:160])

    def close(self):
        shutil.rmtree(self.dir, ignore_errors=True)


def steps_of(cands, targets):
    """What there is to add, in the order that matters: [(label, add(spec), kind, item)]."""
    return [(label, add, 'try', label) for label, add in cands] + \
        [(t['iface'], (lambda x: lambda s: add_to(s, [x]))(t), 'target', t) for t in targets]


def members_of(t):
    """A target's members: [(kind, name, access)]."""
    return [('fields', n, a) for n, a in t['fields'].items()] + [('events', n, None) for n in t['events']]


def settle(spec, db, catalog):
    """-> (the spec to build, the speed-limit targets in it, [{what, why}] left out, how the trial went, the
    "signalsToTry" candidates added).

    Each run of the generator takes the head unit some seconds (3.4 s on the G21), so everything is tried at once first:
    where the unit takes it all, that is one run, and one more that shows the trial can be believed. Only where it does
    not is the list halved, and halved again, down to what is refused. Every step that is kept has been tried together
    with all that was kept before it, so what is built is always something that generated as a whole."""
    base, cands = candidates(spec)
    extra = spec.get('signalsToTry')
    have = set(spec.get('signals', {})) | set(extra if isinstance(extra, dict) else ())
    targets, refused = pick(db, have), pick(db, have, as_032=True)
    targets += pick_about(db, have, targets)            # after the sign's: they matter more if the time runs out
    steps = steps_of(cands, targets)
    untried = lambda why='not tried': [{'what': s[0], 'why': why} for s in steps]
    try:
        trial = Trial(catalog, db)
    except Exception as e:
        return base, [], untried(), 'the trial could not be set up: %s' % e, []
    cur, kept, added, rejected = base, [], [], []

    def with_all(group):
        nxt = copy.deepcopy(cur)
        for s in group:
            s[1](nxt)
        return nxt

    def keep(group, nxt):
        nonlocal cur
        cur = nxt
        for _, _, kind, item in group:
            (added if kind == 'try' else kept).append(item)

    def one_by_one(step, why):
        """An interface that does not generate as a whole: its members one at a time."""
        nonlocal cur
        t, out = step[3], []
        part, singles = dict(t, fields={}, events=[]), members_of(t)
        for kind, name, access in singles if len(singles) > 1 else []:
            if not trial.time_for_more():
                out.append({'what': t['iface'] + '.' + name, 'why': 'not tried (no time left)'})
                continue
            one = copy.deepcopy(part)
            if kind == 'fields':
                one['fields'][name] = access
            else:
                one['events'].append(name)
            nxt = add_to(copy.deepcopy(cur), [one])
            try:
                trial.run(nxt)
                part, best = one, nxt
            except (Refused, Unanswered) as e:
                out.append({'what': t['iface'] + '.' + name, 'why': str(e)})
        if part['fields'] or part['events']:
            cur = best
            kept.append(part)
            rejected.extend(out)
        else:
            rejected.append({'what': t['iface'], 'why': why})       # none of it: the interface, once

    def sift(group):
        """Adds what generates of a group known not to generate as a whole."""
        half = len(group) // 2
        for g in (group[:half], group[half:]):
            if not trial.time_for_more():
                rejected.extend({'what': s[0], 'why': 'not tried (no time left)'} for s in g)
                continue
            nxt = with_all(g)
            try:
                trial.run(nxt)
                keep(g, nxt)
            except (Refused, Unanswered) as e:
                narrow(g, str(e))

    def narrow(g, why):
        if len(g) > 1:
            sift(g)
        elif g[0][2] == 'target':
            one_by_one(g[0], why)
        else:
            rejected.append({'what': g[0][0], 'why': why})

    try:
        whole = why_not = None
        if steps:
            try:
                trial.run(with_all(steps))
                whole = True
            except (Refused, Unanswered) as e:
                why_not = str(e)
        if not whole:
            # what earlier versions installed with must generate: if it does not here, the trial is not the app manager's
            try:
                trial.run(base)
            except (Refused, Unanswered) as e:
                return base, [], untried(), 'no trial on this unit (%s)' % e, []
        # 0.3.2 added exactly these, untried, and the app manager refused the update. So a trial that takes them all
        # is not telling what the app manager will do: then nothing is added on its word. (No answer is no refusal.)
        if refused:
            try:
                trial.run(add_to(copy.deepcopy(base), refused))
                return base, [], untried(), 'the trial takes what the app manager refused in 0.3.2: not trusted, nothing added', []
            except Refused:
                pass
            except Unanswered as e:
                return base, [], untried(), 'the trial gave no answer on what the app manager refused in 0.3.2 (%s): nothing added' % e, []
        if whole:
            keep(steps, with_all(steps))
        elif steps:
            narrow(steps, why_not)
        return cur, kept, rejected, 'tried on this unit: %d runs, %d s' % (trial.runs, int(time.monotonic() - trial.t0)), added
    finally:
        trial.close()


def write_whole(path, text):
    """The file replaced in one step: never left half written."""
    tmp = path + '.new'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)
    os.replace(tmp, path)


def write_targets(path, targets, rejected, how, added):
    write_whole(path, ("'use strict';\n// written by tools/build_app.py on this head unit: the car's speed-limit and limiter signals this build reads\n"
                '// (read-only), what was left out because BMW\'s interface generator did not take it, and how the trial went\n'
                'module.exports = ' + json.dumps(targets, indent=1) + ';\n'
                'module.exports.rejected = ' + json.dumps(rejected, indent=1) + ';\n'
                'module.exports.trial = ' + json.dumps(how) + ';\n'
                'module.exports.added = ' + json.dumps(added) + ';\n'))


def untouched(adir, text):
    """The app.json as it is in the repository. A build writes what it settled into it, so a second build in the same folder
    (after an install that failed, say) would take that for what earlier versions installed with. The first one leaves the
    original beside it, with the text it wrote: found again, that is a build's own and the original counts."""
    try:
        with open(os.path.join(adir, ORIGINAL), encoding='utf-8') as f:
            kept = json.load(f)
        if kept.get('written') == text and isinstance(kept.get('original'), str):
            return kept['original']
    except (OSError, ValueError, AttributeError):
        pass
    return text


def prepare(adir, catalog=None):
    """On a head unit: settles the app folder's app.json and mt_probe_targets.js. Returns a summary, or None (a PC)."""
    catalog = catalog or CATALOG
    if not os.path.isfile(catalog):
        return None
    manifest, module = os.path.join(adir, 'app.json'), os.path.join(adir, 'mt_probe_targets.js')
    with open(manifest, encoding='utf-8') as f:
        found = f.read()
    original = untouched(adir, found)
    spec = json.loads(original)
    try:
        with open(catalog, encoding='utf-8') as f:
            db = json.load(f)
        final, targets, rejected, how, added = settle(spec, db, catalog)
    except Exception as e:   # the app builds with what earlier versions installed with
        final, targets, rejected, how, added = candidates(spec)[0], [], [], 'not settled: %s' % e, []
    write_targets(module, targets, rejected, how, added)
    text = json.dumps(final, indent=2, ensure_ascii=False) + '\n' if final.get('signals') != spec.get('signals') else original
    if text != original:
        write_whole(os.path.join(adir, ORIGINAL), json.dumps({'original': original, 'written': text}))
    if text != found:
        write_whole(manifest, text)
    return {'added': sum(len(t['fields']) + len(t['events']) for t in targets) + len(added), 'targets': targets, 'rejected': rejected,
            'trial': how, 'tried': added, 'signals': final.get('signals', {})}


def main(argv):
    if len(argv) == 2 and argv[0] == '--pick':
        with open(argv[1], encoding='utf-8') as f:
            db = json.load(f)
        targets = pick(db)
        targets += pick_about(db, (), targets)
        print(json.dumps({'targets': targets, 'signals': add_to({}, targets)['signals']}))
        return 0
    if len(argv) == 2 and argv[0] == '--prepare':
        print(json.dumps(prepare(argv[1])))
        return 0
    for app_id in [a for a in argv if not a.startswith('-')]:
        adir = os.path.join(ROOT, 'apps', app_id)
        if os.path.isfile(os.path.join(adir, 'app.json')):
            try:
                done = prepare(adir)
            except Exception as e:   # app.json is as it was: what earlier versions installed with
                done = None
                print('%s: the car\'s signals were not settled (%s): built with what earlier versions installed with' % (app_id, e))
            if done:
                print('%s: %d car signals added, %d left out; %s' % (app_id, done['added'], len(done['rejected']), done['trial']))
    return subprocess.call([sys.executable, os.path.join(ROOT, 'kit', 'tools', 'build.py')] + argv, cwd=ROOT)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
