/* NG7 KICKBOXING — pure game logic (no DOM). Shared by app.js and node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NG7Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* v3 tempo: snappy punches, committed kicks, short recoveries so
     combinations chain like a real exchange instead of posing between hits. */
  var MOVES = {
    jab:      { dmg: 4,  legDmg: 0,  stamina: 4,  startup: 0.07, active: 0.06, recover: 0.16, range: 1.62, height: 'high', push: 0.02, label: 'لكمة يسار' },
    cross:    { dmg: 6,  legDmg: 0,  stamina: 6,  startup: 0.10, active: 0.07, recover: 0.22, range: 1.7,  height: 'high', push: 0.04, label: 'لكمة يمين' },
    lowkick:  { dmg: 3,  legDmg: 11, stamina: 10, startup: 0.15, active: 0.08, recover: 0.30, range: 2.0, height: 'low',  push: 0.03, label: 'ركلة ساق' },
    bodykick: { dmg: 10, legDmg: 0,  stamina: 14, startup: 0.20, active: 0.09, recover: 0.40, range: 2.1,  height: 'body', push: 0.10, label: 'ركلة جسم' },
    headkick: { dmg: 17, legDmg: 0,  stamina: 20, startup: 0.30, active: 0.10, recover: 0.62, range: 2.1,  height: 'high', push: 0.12, label: 'ركلة رأس' },
    teep:     { dmg: 3,  legDmg: 0,  stamina: 8,  startup: 0.12, active: 0.08, recover: 0.28, range: 2.35, height: 'body', push: 0.55, label: 'دفعة قدم' }
  };
  function moveTotal(move) { var m = MOVES[move]; return m.startup + m.active + m.recover; }

  /* style weights: relative move preference. telegraph = wind-up seconds. */
  var OPPONENTS = [
    { id: 0, name: 'الظل',   style: 'متوازن وهادئ', record: '3 فوز · 2 خسارة',
      hp: 85,  power: 0.75, speed: 0.9,  aggression: 0.68, block: 0.08, check: 0.05,
      combo: 2, feint: 0,    telegraph: 0.42, defense: 0.30, build: 0.95,
      skin: 0xc68863, shorts: 0x2b3a55, gloves: 0x8a1f2d, hair: 0x1a1512,
      weights: { jab: 5, cross: 3, lowkick: 2, bodykick: 1, headkick: 0, teep: 1 } },
    { id: 1, name: 'الصخرة', style: 'قوة خام وضربات ثقيلة', record: '6 فوز · 1 خسارة',
      hp: 120, power: 1.25, speed: 0.78, aggression: 0.72, block: 0.10, check: 0.05,
      combo: 2, feint: 0,    telegraph: 0.48, defense: 0.24,  build: 1.18,
      skin: 0x8a5a3b, shorts: 0x3d3d3d, gloves: 0x1f3a8a, hair: 0x0d0d0d,
      weights: { jab: 2, cross: 5, lowkick: 2, bodykick: 3, headkick: 0, teep: 1 } },
    { id: 2, name: 'البرق',  style: 'سرعة يدين وكومبو خاطف', record: '8 فوز · 2 خسارة',
      hp: 95,  power: 0.85, speed: 1.42, aggression: 0.92, block: 0.15, check: 0.10,
      combo: 3, feint: 0.05, telegraph: 0.34, defense: 0.48, build: 0.9,
      skin: 0xe0ac84, shorts: 0xb8860b, gloves: 0x111111, hair: 0x2a1a0d,
      weights: { jab: 6, cross: 4, lowkick: 2, bodykick: 1, headkick: 1, teep: 2 } },
    { id: 3, name: 'الكاسر', style: 'أخصائي ركلات الساق', record: '10 فوز · 1 خسارة',
      hp: 105, power: 1.0,  speed: 1.1,  aggression: 0.88, block: 0.18, check: 0.25,
      combo: 3, feint: 0.08, telegraph: 0.37, defense: 0.54, build: 1.0,
      skin: 0xa06a42, shorts: 0x14532d, gloves: 0x8a1f2d, hair: 0x14100c,
      weights: { jab: 3, cross: 2, lowkick: 7, bodykick: 3, headkick: 1, teep: 2 } },
    { id: 4, name: 'الصياد', style: 'صياد رؤوس وخدع', record: '12 فوز · 2 خسارة',
      hp: 110, power: 1.1,  speed: 1.2,  aggression: 0.84, block: 0.22, check: 0.2,
      combo: 3, feint: 0.3,  telegraph: 0.40, defense: 0.62, build: 1.02,
      skin: 0xd99e73, shorts: 0x581c87, gloves: 0xd4d4d8, hair: 0x3b2314,
      weights: { jab: 4, cross: 3, lowkick: 3, bodykick: 2, headkick: 4, teep: 1 } },
    { id: 5, name: 'الجدار', style: 'دفاع حديدي وكونتر', record: '14 فوز · 1 خسارة',
      hp: 130, power: 1.05, speed: 1.04, aggression: 0.64, block: 0.45, check: 0.55,
      combo: 2, feint: 0.12, telegraph: 0.37, defense: 0.72, build: 1.1,
      skin: 0x7c4a2d, shorts: 0x0f3d5c, gloves: 0x1f3a8a, hair: 0x0a0a0a,
      weights: { jab: 4, cross: 4, lowkick: 3, bodykick: 2, headkick: 1, teep: 3 } },
    { id: 6, name: 'الملك',  style: 'بطل الحلبة — كل شي', record: '20 فوز · 0 خسارة',
      hp: 145, power: 1.2,  speed: 1.36, aggression: 1.0,  block: 0.35, check: 0.4,
      combo: 4, feint: 0.35, telegraph: 0.31, defense: 0.86, build: 1.05,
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
    o.telegraph = Math.max(0.22, base.telegraph - 0.012 * streak);
    o.defense = Math.min(0.92, (base.defense || 0.3) + 0.015 * streak);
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
  function staminaSpeedFactor(st) { return st < 25 ? 0.82 : st < 50 ? 0.93 : 1; }

  /* combo flow: known sequences recover faster */
  var FLOWS = [['jab', 'cross'], ['cross', 'lowkick'], ['jab', 'lowkick'],
               ['lowkick', 'cross'], ['cross', 'bodykick'], ['jab', 'bodykick'],
               ['lowkick', 'jab'], ['jab', 'cross', 'lowkick'], ['teep', 'headkick']];
  function flowRecoverMul(history, next) {
    var seq = history.slice(-2).concat([next]).join(',');
    for (var i = 0; i < FLOWS.length; i++)
      if (FLOWS[i].join(',') === seq) return 0.5;
    var seq2 = history.slice(-1).concat([next]).join(',');
    for (var j = 0; j < FLOWS.length; j++)
      if (FLOWS[j].length === 2 && FLOWS[j].join(',') === seq2) return 0.6;
    return 1;
  }

  /* Cancel window: fraction of recovery that must pass before a buffered
     next strike may interrupt it. Flow combinations cancel early. */
  function cancelFrac(history, next) { return flowRecoverMul(history, next) < 1 ? 0.25 : 0.6; }
  /* Time from first input to the last strike's impact, buffered inputs. */
  function chainTime(moves) {
    var t = 0, hist = [];
    for (var i = 0; i < moves.length; i++) {
      var m = MOVES[moves[i]];
      t += m.startup;
      if (i < moves.length - 1) {
        var flow = flowRecoverMul(hist.concat([moves[i]]), moves[i + 1]);
        t += m.active + m.recover * flow * cancelFrac(hist.concat([moves[i]]), moves[i + 1]);
      }
      hist.push(moves[i]);
    }
    return t;
  }
  /* Expected opponent attacks per 10s at neutral (idle+telegraph+action,
     combo follow-ups counted). Mirrors updateAI constants in app.js. */
  var AI_IDLE_BASE = 0.26;
  function aiAttacksPer10(opp) {
    var idle = (AI_IDLE_BASE / opp.aggression) * 1.05;
    var cycle = idle + opp.telegraph + 0.38 / opp.speed;
    var comboExtra = Math.max(0, (opp.combo || 1) - 1) * 0.75;
    var comboCycle = 0.12 + 0.38 / opp.speed;
    return 10 * (1 + comboExtra) / (cycle + comboExtra * comboCycle);
  }

  /* Defensive AI read: probability the opponent attempts a defense.
     ctx: {sameMoveStreak, stamina, hpFrac, onCooldown}
     Spamming one strike teaches him; tired/hurt defenders read worse. */
  function defenseChance(opp, move, ctx) {
    ctx = ctx || {};
    if (ctx.onCooldown && (ctx.sameMoveStreak || 0) < 3) return 0; /* timed spam gets read anyway */
    var base = opp.defense != null ? opp.defense : 0.3;
    var read = 0.62 + Math.min(0.45, (ctx.sameMoveStreak || 0) * 0.17); /* adaptation */
    var condition = 0.55 + 0.45 * Math.min(1, (ctx.stamina == null ? 100 : ctx.stamina) / 70);
    if (ctx.hpFrac != null && ctx.hpFrac < 0.3) condition *= 0.78;
    var moveFactor = move === 'jab' ? 0.82 : move === 'headkick' ? 1.12 : 1; /* jab is hardest to read */
    var chance = base * read * condition * moveFactor + (ctx.sameMoveStreak >= 2 ? 0.12 : 0);
    if (ctx.comboPressure) chance *= 0.3; /* mid-combination: too busy to read */
    return Math.max(0.02, Math.min(0.9, chance));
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
           moveTotal: moveTotal, cancelFrac: cancelFrac, chainTime: chainTime,
           AI_IDLE_BASE: AI_IDLE_BASE, aiAttacksPer10: aiAttacksPer10, defenseChance: defenseChance,
           resolveStrike: resolveStrike, legSpeedFactor: legSpeedFactor,
           staminaSpeedFactor: staminaSpeedFactor, flowRecoverMul: flowRecoverMul,
           knockdownOutcome: knockdownOutcome, decisionWinner: decisionWinner,
           DEFAULT_SAVE: DEFAULT_SAVE, parseSave: parseSave, applyWin: applyWin };
});
