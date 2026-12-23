/* NG7 KICKBOXING — pure game logic (no DOM). Shared by app.js and node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NG7Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MOVES = {
    jab:      { dmg: 4,  legDmg: 0,  stamina: 5,  startup: 0.09, active: 0.08, recover: 0.22, range: 1.62, height: 'high', push: 0.02, label: 'لكمة يسار' },
    cross:    { dmg: 6,  legDmg: 0,  stamina: 7,  startup: 0.13, active: 0.09, recover: 0.30, range: 1.7,  height: 'high', push: 0.04, label: 'لكمة يمين' },
    lowkick:  { dmg: 3,  legDmg: 11, stamina: 11, startup: 0.20, active: 0.10, recover: 0.42, range: 2.0, height: 'low',  push: 0.03, label: 'ركلة ساق' },
    bodykick: { dmg: 10, legDmg: 0,  stamina: 15, startup: 0.26, active: 0.11, recover: 0.55, range: 2.1,  height: 'body', push: 0.10, label: 'ركلة جسم' },
    headkick: { dmg: 17, legDmg: 0,  stamina: 22, startup: 0.38, active: 0.12, recover: 0.85, range: 2.1,  height: 'high', push: 0.12, label: 'ركلة رأس' },
    teep:     { dmg: 3,  legDmg: 0,  stamina: 9,  startup: 0.16, active: 0.10, recover: 0.38, range: 2.35, height: 'body', push: 0.55, label: 'دفعة قدم' }
  };

  /* style weights: relative move preference. telegraph = wind-up seconds. */
  var OPPONENTS = [
    { id: 0, name: 'الظل',   style: 'متوازن وهادئ', record: '3 فوز · 2 خسارة',
      hp: 85,  power: 0.75, speed: 0.8,  aggression: 0.55, block: 0.08, check: 0.05,
      combo: 1, feint: 0,    telegraph: 0.55, build: 0.95,
      skin: 0xc68863, shorts: 0x2b3a55, gloves: 0x8a1f2d, hair: 0x1a1512,
      weights: { jab: 5, cross: 3, lowkick: 2, bodykick: 1, headkick: 0, teep: 1 } },
    { id: 1, name: 'الصخرة', style: 'قوة خام وضربات ثقيلة', record: '6 فوز · 1 خسارة',
      hp: 120, power: 1.25, speed: 0.7,  aggression: 0.6,  block: 0.10, check: 0.05,
      combo: 1, feint: 0,    telegraph: 0.6,  build: 1.18,
      skin: 0x8a5a3b, shorts: 0x3d3d3d, gloves: 0x1f3a8a, hair: 0x0d0d0d,
      weights: { jab: 2, cross: 5, lowkick: 2, bodykick: 3, headkick: 0, teep: 1 } },
    { id: 2, name: 'البرق',  style: 'سرعة يدين وكومبو خاطف', record: '8 فوز · 2 خسارة',
      hp: 95,  power: 0.85, speed: 1.3,  aggression: 0.85, block: 0.15, check: 0.10,
      combo: 3, feint: 0.05, telegraph: 0.42, build: 0.9,
      skin: 0xe0ac84, shorts: 0xb8860b, gloves: 0x111111, hair: 0x2a1a0d,
      weights: { jab: 6, cross: 4, lowkick: 2, bodykick: 1, headkick: 1, teep: 2 } },
    { id: 3, name: 'الكاسر', style: 'أخصائي ركلات الساق', record: '10 فوز · 1 خسارة',
      hp: 105, power: 1.0,  speed: 1.0,  aggression: 0.8,  block: 0.18, check: 0.25,
      combo: 2, feint: 0.08, telegraph: 0.45, build: 1.0,
      skin: 0xa06a42, shorts: 0x14532d, gloves: 0x8a1f2d, hair: 0x14100c,
      weights: { jab: 3, cross: 2, lowkick: 7, bodykick: 3, headkick: 1, teep: 2 } },
    { id: 4, name: 'الصياد', style: 'صياد رؤوس وخدع', record: '12 فوز · 2 خسارة',
      hp: 110, power: 1.1,  speed: 1.1,  aggression: 0.75, block: 0.22, check: 0.2,
      combo: 2, feint: 0.3,  telegraph: 0.48, build: 1.02,
      skin: 0xd99e73, shorts: 0x581c87, gloves: 0xd4d4d8, hair: 0x3b2314,
      weights: { jab: 4, cross: 3, lowkick: 3, bodykick: 2, headkick: 4, teep: 1 } },
    { id: 5, name: 'الجدار', style: 'دفاع حديدي وكونتر', record: '14 فوز · 1 خسارة',
      hp: 130, power: 1.05, speed: 0.95, aggression: 0.55, block: 0.45, check: 0.55,
      combo: 2, feint: 0.12, telegraph: 0.45, build: 1.1,
      skin: 0x7c4a2d, shorts: 0x0f3d5c, gloves: 0x1f3a8a, hair: 0x0a0a0a,
      weights: { jab: 4, cross: 4, lowkick: 3, bodykick: 2, headkick: 1, teep: 3 } },
    { id: 6, name: 'الملك',  style: 'بطل الحلبة — كل شي', record: '20 فوز · 0 خسارة',
      hp: 145, power: 1.2,  speed: 1.25, aggression: 0.95, block: 0.35, check: 0.4,
      combo: 4, feint: 0.35, telegraph: 0.38, build: 1.05,
      skin: 0xb57a52, shorts: 0x7f1d1d, gloves: 0xb8860b, hair: 0x171310,
      weights: { jab: 5, cross: 4, lowkick: 4, bodykick: 3, headkick: 3, teep: 2 } }
  ];

  function endlessOpponent(streak) {
    var base = OPPONENTS[streak % OPPONENTS.length];
    var lvl = Math.floor(streak / OPPONENTS.length) + 1;
    var o = JSON.parse(JSON.stringify(base));
    o.name = base.name + ' ' + (lvl + 1);
    o.hp = Math.round(base.hp * (1 + 0.12 * streak));
    o.power = base.power * (1 + 0.06 * streak);
    o.speed = Math.min(1.7, base.speed * (1 + 0.04 * streak));
    o.aggression = Math.min(1, base.aggression + 0.03 * streak);
    o.block = Math.min(0.6, base.block + 0.02 * streak);
    o.check = Math.min(0.7, base.check + 0.02 * streak);
    o.telegraph = Math.max(0.26, base.telegraph - 0.015 * streak);
    o.endlessLevel = streak + 1;
    return o;
  }

  /* Resolve a strike that reached its active frame.
     att/def: {stamina, leg, blocking, blockAge, dodging, ducking, counter}
     Returns outcome describing damage/effects. Pure. */
  function resolveStrike(moveName, att, def, distance, powerMul) {
    var m = MOVES[moveName];
    var out = { result: 'whiff', dmg: 0, legDmg: 0, attLegDmg: 0, push: 0,
                defStaminaDrain: 0, counter: false, checked: false };
    if (distance > m.range) return out;
    /* evasion */
    if (def.dodging) { out.result = 'dodged'; return out; }
    if (def.ducking && m.height === 'high') { out.result = 'ducked'; return out; }
    var power = (powerMul || 1) * (0.65 + 0.35 * Math.min(1, att.stamina / 60));
    var dmg = m.dmg * power;
    if (att.counter) { dmg *= 1.6; out.counter = true; }
    out.push = m.push;
    if (def.blocking) {
      if (m.height === 'low') {
        if (def.blockAge <= 0.35) { /* timed check */
          out.result = 'checked'; out.checked = true; out.attLegDmg = 6; out.push = 0;
          return out;
        }
        out.result = 'blocked'; out.dmg = dmg * 0.35; out.legDmg = m.legDmg * 0.45;
        out.defStaminaDrain = 6; return out;
      }
      var keep = m.height === 'body' ? 0.4 : 0.15;
      out.result = 'blocked'; out.dmg = dmg * keep;
      out.defStaminaDrain = 4 + m.dmg * 0.5;
      if (moveName === 'teep') out.push = m.push * 0.4;
      return out;
    }
    out.result = 'hit'; out.dmg = dmg; out.legDmg = m.legDmg * power;
    return out;
  }

  function legSpeedFactor(leg) { return 0.55 + 0.45 * Math.max(0, Math.min(100, leg)) / 100; }
  function staminaSpeedFactor(st) { return st < 25 ? 0.75 : st < 50 ? 0.9 : 1; }

  /* combo flow: known sequences recover faster */
  var FLOWS = [['jab', 'cross'], ['cross', 'lowkick'], ['jab', 'lowkick'],
               ['lowkick', 'cross'], ['jab', 'cross', 'lowkick'], ['teep', 'headkick']];
  function flowRecoverMul(history, next) {
    var seq = history.slice(-2).concat([next]).join(',');
    for (var i = 0; i < FLOWS.length; i++)
      if (FLOWS[i].join(',') === seq) return 0.65;
    var seq2 = history.slice(-1).concat([next]).join(',');
    for (var j = 0; j < FLOWS.length; j++)
      if (FLOWS[j].length === 2 && FLOWS[j].join(',') === seq2) return 0.75;
    return 1;
  }

  /* knockdown: returns {ko, getUpHp} */
  function knockdownOutcome(totalKnockdowns) {
    if (totalKnockdowns >= 3) return { ko: true, getUpHp: 0 };
    return { ko: false, getUpHp: 38 - 9 * (totalKnockdowns - 1) };
  }

  function decisionWinner(pScore, oScore) {
    if (pScore === oScore) return 'draw';
    return pScore > oScore ? 'player' : 'opponent';
  }

  var DEFAULT_SAVE = { unlocked: 1, beaten: [], endlessBest: 0, endlessUnlocked: false,
                       sound: false, vibration: true, wins: 0, losses: 0, seenHelp: false };
  function parseSave(raw) {
    var s = JSON.parse(JSON.stringify(DEFAULT_SAVE));
    if (!raw) return s;
    try {
      var o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!o || typeof o !== 'object') return s;
      if (Number.isFinite(o.unlocked)) s.unlocked = Math.max(1, Math.min(7, o.unlocked | 0));
      if (Array.isArray(o.beaten)) s.beaten = o.beaten.filter(function (n) { return Number.isInteger(n) && n >= 0 && n < 7; });
      if (Number.isFinite(o.endlessBest)) s.endlessBest = Math.max(0, o.endlessBest | 0);
      s.endlessUnlocked = !!o.endlessUnlocked || s.beaten.length >= 7;
      s.sound = !!o.sound; s.vibration = o.vibration !== false;
      if (Number.isFinite(o.wins)) s.wins = Math.max(0, o.wins | 0);
      if (Number.isFinite(o.losses)) s.losses = Math.max(0, o.losses | 0);
      s.seenHelp = !!o.seenHelp;
      return s;
    } catch (e) { return s; }
  }
  function applyWin(save, oppId, endlessStreak) {
    var s = parseSave(save);
    if (oppId != null && oppId >= 0 && oppId < 7) {
      if (s.beaten.indexOf(oppId) < 0) s.beaten.push(oppId);
      s.unlocked = Math.max(s.unlocked, Math.min(7, oppId + 2));
      if (s.beaten.length >= 7) s.endlessUnlocked = true;
    }
    if (endlessStreak != null) s.endlessBest = Math.max(s.endlessBest, endlessStreak);
    s.wins++;
    return s;
  }

  return { MOVES: MOVES, OPPONENTS: OPPONENTS, endlessOpponent: endlessOpponent,
           resolveStrike: resolveStrike, legSpeedFactor: legSpeedFactor,
           staminaSpeedFactor: staminaSpeedFactor, flowRecoverMul: flowRecoverMul,
           knockdownOutcome: knockdownOutcome, decisionWinner: decisionWinner,
           DEFAULT_SAVE: DEFAULT_SAVE, parseSave: parseSave, applyWin: applyWin };
});
