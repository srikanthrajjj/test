// Floppy FC physics: a 2D side-view match (planck.js / Box2D) drawn in 3D.
// Each team has 2 floppy players. One button per team: press = jump + kick, release = leg swings back.
import { World, Vec2, Box, Circle, Edge, Polygon, RevoluteJoint } from 'planck';

export const FIELD = { halfW: 11, goalX: 9.4, ceil: 13 };
export const TEAM_DIR = [1, -1]; // red attacks right, blue attacks left

export const MUTATORS = [
  { id: 'classic', name: 'CLASSIC', emoji: '⚽', tip: 'Tap to jump and kick!' },
  { id: 'moon', name: 'MOON GRAVITY', emoji: '🌙', tip: 'Everything floats', gravity: -5.6 },
  { id: 'giant', name: 'GIANT BALL', emoji: '🎈', tip: 'The ball is HUGE', ballR: 1.05, ballDensity: 0.035 },
  { id: 'ice', name: 'ICE PITCH', emoji: '🧊', tip: 'No grip at all', groundFriction: 0, footFriction: 0 },
  { id: 'tiny', name: 'TINY GOALS', emoji: '🤏', tip: 'Aim low', goalH: 1.55 },
  { id: 'heads', name: 'BIG HEADS', emoji: '🤯', tip: 'Heavy heads, big headers', headScale: 1.85 },
  { id: 'two', name: 'TWO BALLS', emoji: '⚽⚽', tip: 'Double the chaos', balls: 2 },
  { id: 'bouncy', name: 'BOUNCY CASTLE', emoji: '🏰', tip: 'Everything bounces', bounce: 0.96, playerBounce: 0.55 },
];

const CAT_GROUND = 0x0001, CAT_PLAYER = 0x0002, CAT_ARM = 0x0004, CAT_BALL = 0x0008;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Match {
  /**
   * @param {object} o
   * @param {object} o.mutator one of MUTATORS
   * @param {boolean[]} o.cpu which teams are computer controlled
   * @param {number} o.cpuSkill 0..1
   * @param {object} o.events { goal(team, ball, info), kick(info), jump(team), header(), post(), bump(speed) }
   */
  constructor({ mutator = MUTATORS[0], cpu = [false, true], cpuSkill = 0.6, events = {} }) {
    this.mut = mutator;
    this.cpu = cpu;
    this.cpuSkill = cpuSkill;
    this.ev = events;
    this.goalH = mutator.goalH || 3.1;
    this.time = 0;
    this.scored = false;
    this.teams = [0, 1].map((t) => ({ held: false, holdLeft: 0, aiTimer: 0.4 + Math.random() * 0.3, pressT: 9 }));
    this.world = new World({ gravity: Vec2(0, mutator.gravity || -13) });
    this.players = [];
    this.balls = [];
    this._hits = [];
    this._buildField();
    for (let t = 0; t < 2; t++) for (let s = 0; s < 2; s++) this.players.push(this._buildPlayer(t, s));
    const nb = mutator.balls || 1;
    for (let i = 0; i < nb; i++) this.balls.push(this._buildBall(nb === 1 ? 0 : (i ? 1.4 : -1.4)));
    this.world.on('begin-contact', (c) => this._contact(c, 1));
    this.world.on('end-contact', (c) => this._contact(c, -1));
  }

  _buildField() {
    const { halfW, goalX, ceil } = FIELD;
    const w = this.world, gh = this.goalH;
    const ground = w.createBody();
    const gf = this.mut.groundFriction ?? 0.9;
    ground.createFixture(new Edge(Vec2(-halfW - 1, 0), Vec2(halfW + 1, 0)), { friction: gf, userData: { kind: 'ground' }, filterCategoryBits: CAT_GROUND });
    for (const s of [-1, 1]) {
      ground.createFixture(new Edge(Vec2(s * halfW, 0), Vec2(s * halfW, ceil)), { friction: 0.2, userData: { kind: 'wall' }, filterCategoryBits: CAT_GROUND });
      // goal roof: sloped so a ball on top rolls back into play
      ground.createFixture(new Polygon([Vec2(s * goalX, gh), Vec2(s * halfW, gh), Vec2(s * halfW, gh + 0.55), Vec2(s * goalX, gh + 0.2)]),
        { friction: 0.3, restitution: 0.3, userData: { kind: 'bar' }, filterCategoryBits: CAT_GROUND });
      ground.createFixture(new Circle(Vec2(s * goalX, gh + 0.1), 0.12), { restitution: 0.6, userData: { kind: 'bar' }, filterCategoryBits: CAT_GROUND });
    }
    ground.createFixture(new Edge(Vec2(-halfW, ceil), Vec2(halfW, ceil)), { userData: { kind: 'wall' }, filterCategoryBits: CAT_GROUND });
  }

  _buildPlayer(team, slot) {
    const dir = TEAM_DIR[team];
    const x = -dir * (slot === 0 ? 6.4 : 2.7);
    const hs = this.mut.headScale || 1;
    const group = -(1 + team * 2 + slot);
    const bounce = this.mut.playerBounce || 0.05;
    const p = { team, slot, dir, ground: 0, groundGrace: 0, kickUsed: false, lieT: 0, bodies: [] };
    const fx = (kind, extra = {}) => Object.assign({ density: 1, friction: 0.7, restitution: bounce, filterGroupIndex: group,
      filterCategoryBits: CAT_PLAYER, filterMaskBits: CAT_GROUND | CAT_PLAYER | CAT_BALL, userData: { kind, p } }, extra);
    const w = this.world;
    const ty = 1.42;
    const torso = w.createBody({ type: 'dynamic', position: Vec2(x, ty), angularDamping: 0.4 });
    torso.createFixture(new Box(0.28, 0.45), fx('body', { density: 1 }));
    torso.createFixture(new Circle(Vec2(0, 0.47 + 0.38 * hs), 0.38 * hs), fx('head', { density: 0.55, restitution: Math.max(bounce, 0.35) }));
    const footF = this.mut.footFriction ?? 1.1;
    torso.createFixture(new Box(0.11, 0.45, Vec2(-dir * 0.06, -0.9), 0), fx('leg', { density: 1.3 }));
    torso.createFixture(new Box(0.2, 0.06, Vec2(dir * 0.02, -1.36), 0), fx('foot', { density: 1.3, friction: footF }));
    const leg = w.createBody({ type: 'dynamic', position: Vec2(x + dir * 0.06, ty - 0.9), angularDamping: 0.2 });
    leg.createFixture(new Box(0.12, 0.45), fx('kleg', { density: 1.1 }));
    leg.createFixture(new Box(0.21, 0.07, Vec2(dir * 0.08, -0.41), 0), fx('kfoot', { density: 1.1, friction: footF }));
    const hip = w.createJoint(new RevoluteJoint({
      enableMotor: true, maxMotorTorque: 32, motorSpeed: 0, enableLimit: true,
      lowerAngle: dir > 0 ? -0.5 : -2.4, upperAngle: dir > 0 ? 2.4 : 0.5,
    }, torso, leg, Vec2(x + dir * 0.06, ty - 0.45)));
    const arms = [-1, 1].map((k) => {
      const a = w.createBody({ type: 'dynamic', position: Vec2(x, ty + 0.36 - 0.33), angle: k * 0.35, angularDamping: 1.2 });
      a.createFixture(new Box(0.07, 0.34), { density: 0.25, friction: 0.5, filterGroupIndex: group, filterCategoryBits: CAT_ARM, filterMaskBits: CAT_GROUND, userData: { kind: 'arm', p } });
      w.createJoint(new RevoluteJoint({}, torso, a, Vec2(x, ty + 0.36)));
      return a;
    });
    Object.assign(p, { torso, leg, hip, arms, bodies: [torso, leg, ...arms] });
    p.mass = p.bodies.reduce((m, b) => m + b.getMass(), 0);
    return p;
  }

  _buildBall(x) {
    const r = this.mut.ballR || 0.38;
    const b = this.world.createBody({ type: 'dynamic', bullet: true, position: Vec2(x, 6.2), linearDamping: 0.05, angularDamping: 0.25 });
    b.createFixture(new Circle(r), {
      density: this.mut.ballDensity || 0.16, friction: 0.5, restitution: this.mut.bounce || 0.66,
      filterCategoryBits: CAT_BALL, filterMaskBits: CAT_GROUND | CAT_PLAYER | CAT_BALL, userData: { kind: 'ball' },
    });
    b.setLinearVelocity(Vec2((Math.random() - 0.5) * 2.5, 0));
    const ball = { body: b, r, lastTeam: -1, lastKind: '', scored: false, perfect: false };
    b.getFixtureList().getUserData().ball = ball;
    return ball;
  }

  _contact(c, d) {
    const ua = c.getFixtureA().getUserData(), ub = c.getFixtureB().getUserData();
    if (!ua || !ub) return;
    for (const [a, b] of [[ua, ub], [ub, ua]]) {
      if (a.kind === 'ground' && b.p && (b.kind === 'foot' || b.kind === 'leg' || b.kind === 'kfoot' || b.kind === 'kleg')) b.p.ground = Math.max(0, b.p.ground + d);
      if (d > 0 && a.kind === 'ball' && b.p) this._hits.push({ ball: a.ball, p: b.p, kind: b.kind });
      if (d > 0 && a.kind === 'ball' && b.kind === 'bar') this.ev.post?.();
    }
  }

  /** Press or release a team's button. */
  press(team, down) {
    const t = this.teams[team];
    if (down === t.held) return;
    t.held = down;
    if (!down) return;
    t.pressT = 0;
    let jumped = false;
    for (const p of this.players) {
      if (p.team !== team) continue;
      p.kickUsed = false;
      if (p.ground > 0 || p.groundGrace > 0) {
        jumped = true;
        const pos = p.torso.getPosition();
        const target = this._nearestBall(pos.x, pos.y).body.getPosition();
        const vx = clamp((target.x - pos.x) * 0.55, -2.4, 2.4) + p.dir * 0.7;
        const vy = 7.4 + Math.random() * 0.6;
        for (const b of p.bodies) b.applyLinearImpulse(Vec2(vx * b.getMass(), vy * b.getMass()), b.getWorldCenter(), true);
        // a little random spin: sometimes you get a bicycle kick, sometimes a faceplant
        p.torso.setAngularVelocity(p.torso.getAngularVelocity() + p.dir * (Math.random() * 3.0 - 1.1));
        p.groundGrace = 0;
      }
    }
    this.ev.jump?.(team, jumped);
  }

  _nearestBall(x, y) {
    let best = this.balls[0], bd = 1e9;
    for (const b of this.balls) { const q = b.body.getPosition(); const d = (q.x - x) ** 2 + (q.y - y) ** 2; if (d < bd) { bd = d; best = b; } }
    return best;
  }

  _ai(team, dt) {
    const t = this.teams[team];
    if (t.held) { t.holdLeft -= dt; if (t.holdLeft <= 0) this.press(team, false); return; }
    t.aiTimer -= dt;
    if (t.aiTimer > 0) return;
    t.aiTimer = 0.08;
    const skill = this.cpuSkill;
    let want = false;
    for (const p of this.players) {
      if (p.team !== team || p.ground <= 0) continue;
      const q = p.torso.getPosition();
      for (const b of this.balls) {
        const bp = b.body.getPosition(), bv = b.body.getLinearVelocity();
        const fx = bp.x + bv.x * 0.15, fy = bp.y + bv.y * 0.15;
        const ahead = (fx - q.x) * p.dir;
        if (ahead > -0.5 && ahead < 2.3 + skill && fy < 3.6) want = true;
        if (Math.abs(fx - q.x) < 1.6 && fy > 2.5 && fy < 4.6 && bv.y < 1) want = true; // header
      }
    }
    if (!want && Math.random() < 0.06 + 0.06 * skill) want = true; // hop toward the action
    if (want && Math.random() < 0.55 + 0.4 * skill) {
      this.press(team, true);
      t.holdLeft = 0.16 + Math.random() * 0.22;
      t.aiTimer = 0.5 - 0.25 * skill + Math.random() * 0.25;
    }
  }

  step(dt) {
    this.time += dt;
    for (let team = 0; team < 2; team++) {
      if (this.cpu[team]) this._ai(team, dt);
      this.teams[team].pressT += dt;
    }
    for (const p of this.players) {
      const held = this.teams[p.team].held;
      const target = held ? p.dir * 2.25 : -p.dir * 0.12;
      const ang = p.hip.getJointAngle();
      p.hip.setMotorSpeed(clamp((target - ang) * 16, -24, 24));
      if (p.ground > 0) p.groundGrace = 0.12; else p.groundGrace -= dt;
      const a = wrap(p.torso.getAngle()), w = p.torso.getAngularVelocity();
      if (p.ground > 0) {
        // wobbly self-balance: an under-damped spring so they sway like jelly
        const I = p.torso.getInertia() + 0.6;
        p.torso.applyTorque(clamp(I * (-42 * a - 3.6 * w), -75, 75), true);
      }
      // get back up after lying on the floor for a moment
      const v = p.torso.getLinearVelocity();
      if (Math.abs(a) > 1.05 && p.torso.getPosition().y < 1.25 && Math.hypot(v.x, v.y) < 2.2) p.lieT += dt; else p.lieT = 0;
      if (p.lieT > 0.45) {
        p.lieT = 0;
        for (const b of p.bodies) b.applyLinearImpulse(Vec2(0, 6.2 * b.getMass()), b.getWorldCenter(), true);
        p.torso.setAngularVelocity(-Math.sign(a) * (Math.abs(a) > 2.3 ? 9.5 : 7.5));
      }
    }
    this.world.step(dt, 8, 3);

    // kicks: bonus power when the press was well timed (the skill part)
    for (const h of this._hits) {
      const { ball, p, kind } = h;
      ball.lastTeam = p.team; ball.lastKind = kind;
      const t = this.teams[p.team];
      const bb = ball.body;
      if ((kind === 'kfoot' || kind === 'kleg') && t.held && !p.kickUsed && t.pressT < 0.45) {
        p.kickUsed = true;
        const perfect = t.pressT > 0.02 && t.pressT < 0.2;
        const m = bb.getMass();
        const power = perfect ? 15 : 8;
        const up = perfect ? 0.5 + Math.random() * 0.35 : 0.65;
        const dx = p.dir, n = Math.hypot(dx, up);
        bb.applyLinearImpulse(Vec2((dx / n) * power * m, (up / n) * power * m), bb.getWorldCenter(), true);
        ball.perfect = perfect;
        this.ev.kick?.({ perfect, team: p.team, x: bb.getPosition().x, y: bb.getPosition().y });
      } else if (kind === 'head') {
        const v = bb.getLinearVelocity();
        if (Math.hypot(v.x, v.y) > 3) this.ev.header?.();
      } else {
        const v = bb.getLinearVelocity();
        this.ev.bump?.(Math.hypot(v.x, v.y));
      }
    }
    this._hits.length = 0;

    // goals
    const { goalX } = FIELD;
    for (const b of this.balls) {
      if (b.scored) continue;
      const q = b.body.getPosition();
      if (q.y < this.goalH - 0.05) {
        let team = -1;
        if (q.x > goalX + 0.25) team = 0;
        else if (q.x < -goalX - 0.25) team = 1;
        if (team >= 0) {
          b.scored = true;
          const own = b.lastTeam >= 0 && b.lastTeam !== team;
          this.ev.goal?.(team, b, { own, header: b.lastKind === 'head', rocket: b.perfect });
        }
      }
    }
  }

  /** Bodies in a fixed order, for rendering and replays. */
  bodies() {
    const out = [];
    for (const p of this.players) out.push(...p.bodies);
    for (const b of this.balls) out.push(b.body);
    return out;
  }
  sample(arr) {
    const bs = this.bodies();
    for (let i = 0; i < bs.length; i++) {
      const q = bs[i].getPosition();
      arr[i * 3] = q.x; arr[i * 3 + 1] = q.y; arr[i * 3 + 2] = bs[i].getAngle();
    }
    return arr;
  }
}
