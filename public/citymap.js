'use strict';
// ---- ნამდვილი რუკა ილუსტრირებულ 3D სტილში ----
// მონაცემები: OpenFreeMap (OpenMapTiles სქემა, OpenStreetMap). ფილებს ტელეფონი
// პირდაპირ იღებს და აქვე ხატავს: გარე ბიბლიოთეკა არ გვჭირდება.
const cityMap = (() => {
  const SOURCE = 'https://tiles.openfreemap.org/planet';
  const LAYERS = new Set(['water', 'waterway', 'landcover', 'landuse', 'park', 'transportation', 'building',
    'transportation_name', 'place', 'water_name', 'mountain_peak']);
  const ANGLE = -20 * Math.PI / 180; // ქალაქი ოდნავ ირიბად
  const PITCH = 0.66; // ზემოდან დახრა
  const LIFT = 1; // სიმაღლის ხილული წილი
  const COS = Math.cos(ANGLE);
  const SIN = Math.sin(ANGLE);
  const MIN_ZOOM = 5;
  const MAX_ZOOM = 18.8;

  // ---- ფილის წაკითხვა (Mapbox Vector Tile) ----
  const utf8 = new TextDecoder();
  function readTile(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 0;
    const varint = () => {
      let value = 0;
      let scale = 1;
      let b;
      do {
        b = bytes[pos++];
        value += (b & 127) * scale;
        scale *= 128;
      } while (b >= 128);
      return value;
    };
    const message = (field) => {
      const end = varint() + pos;
      while (pos < end) {
        const key = varint();
        const wire = key & 7;
        if (field(Math.floor(key / 8), wire)) continue;
        if (wire === 0) varint();
        else if (wire === 2) { const n = varint(); pos += n; } else if (wire === 5) pos += 4;
        else if (wire === 1) pos += 8;
        else throw new Error('tile');
      }
    };
    const string = () => { const n = varint(); pos += n; return utf8.decode(bytes.subarray(pos - n, pos)); };
    const packed = () => { const end = varint() + pos; const list = []; while (pos < end) list.push(varint()); return list; };
    const value = () => {
      let v = null;
      message((f) => {
        if (f === 1) v = string();
        else if (f === 2) { v = view.getFloat32(pos, true); pos += 4; } else if (f === 3) { v = view.getFloat64(pos, true); pos += 8; } else if (f === 4 || f === 5) v = varint();
        else if (f === 6) { const n = varint(); v = n % 2 ? -(n + 1) / 2 : n / 2; } else if (f === 7) v = !!varint();
        else return false;
        return true;
      });
      return v;
    };
    // გეომეტრია: ბრძანებები და zigzag ნაზრდები; თითო რგოლი/ხაზი — ბრტყელი მასივი [x, y, x, y…].
    const shapes = (commands) => {
      const out = [];
      let line = null;
      let x = 0;
      let y = 0;
      for (let i = 0; i < commands.length;) {
        const command = commands[i] & 7;
        let count = Math.floor(commands[i++] / 8);
        if (command === 7) continue;
        while (count--) {
          const a = commands[i++];
          const b = commands[i++];
          x += a % 2 ? -(a + 1) / 2 : a / 2;
          y += b % 2 ? -(b + 1) / 2 : b / 2;
          if (command === 1) out.push(line = []);
          line.push(x, y);
        }
      }
      return out;
    };
    const layers = {};
    const end = bytes.length;
    while (pos < end) {
      const key = varint();
      if (key !== 26) throw new Error('tile');
      const layer = { name: '', extent: 4096, features: [] };
      const keys = [];
      const values = [];
      const raw = [];
      message((f) => {
        if (f === 1) layer.name = string();
        else if (f === 2) {
          const feature = { type: 0, tags: [], geometry: [] };
          message((g) => {
            if (g === 2) feature.tags = packed();
            else if (g === 3) feature.type = varint();
            else if (g === 4) feature.geometry = packed();
            else return false;
            return true;
          });
          raw.push(feature);
        } else if (f === 3) keys.push(string());
        else if (f === 4) values.push(value());
        else if (f === 5) layer.extent = varint();
        else return false;
        return true;
      });
      if (!LAYERS.has(layer.name)) continue;
      layer.features = raw.map((r) => {
        const tags = {};
        for (let i = 0; i < r.tags.length; i += 2) tags[keys[r.tags[i]]] = values[r.tags[i + 1]];
        return { type: r.type, tags, shapes: shapes(r.geometry) };
      });
      layers[layer.name] = layer;
    }
    return layers;
  }

  // ---- ფილების ჩამოტვირთვა ----
  let template = null;
  const tiles = new Map(); // "z/x/y" -> ფილა
  const pending = new Map();
  async function fetchTile(z, x, y) {
    template ||= fetch(SOURCE, { referrerPolicy: 'origin' }).then(async (res) => {
      if (!res.ok) throw new Error('tiles');
      return (await res.json()).tiles[0];
    }).catch((e) => { template = null; throw e; });
    const url = (await template).replace('{z}', z).replace('{x}', x).replace('{y}', y);
    const res = await fetch(url, { referrerPolicy: 'origin' });
    if (res.status === 404 || res.status === 204) return {};
    if (!res.ok) throw new Error('tile');
    let bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    }
    return readTile(bytes);
  }
  function loadTile(z, x, y, done) {
    const key = `${z}/${x}/${y}`;
    if (tiles.has(key)) {
      const hit = tiles.get(key);
      tiles.delete(key);
      tiles.set(key, hit); // ახლახან ნახმარი ბოლოში
      return hit;
    }
    if (!pending.has(key)) {
      pending.set(key, fetchTile(z, x, y).then((data) => {
        tiles.set(key, data);
        if (tiles.size > 90) tiles.delete(tiles.keys().next().value);
        return true;
      }, () => false).finally(() => pending.delete(key)));
    }
    pending.get(key).then(done);
    return null;
  }

  // ---- გეოგრაფია ----
  const mercator = (lat, lon) => {
    const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
    return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
  };
  const latitude = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  const hash = (a, b) => {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // ---- სტილი ----
  const GROUND = '#D9B890';
  const ROADS = {
    motorway: [22, 4, '#E7AD68'], trunk: [19, 3.4, '#E8B471'], primary: [16, 2.8, '#E9BC7D'], secondary: [13, 2.2, '#E2C08E'],
    tertiary: [11, 1.8, '#C6A98A'], minor: [8, 1, '#BFA285'], service: [4.5, 0.5, '#C5A98C'], track: [3, 0, '#C9AC86'],
  };
  const ORDER = ['track', 'service', 'minor', 'tertiary', 'secondary', 'primary', 'trunk', 'motorway'];
  const WALLS = [['#F1DEBD', '#C9A983'], ['#EBD2B0', '#C09C78'], ['#F5E6CC', '#CFB390'], ['#E7D0B4', '#BA987A']];
  const ROOFS = ['#F2E0BF', '#EBD6B2', '#F6E7CB', '#E4CCAA'];
  const TILES_RED = ['#C9794E', '#B96C46', '#D28A5C'];
  const CARS = ['#E58A52', '#E58A52', '#8FB0BE', '#F3E7D2', '#C9685A', '#A8B88A'];

  const sprites = {};
  for (const [name, src] of [['tree', '/map-tree.webp'], ['bench', '/map-bench.webp'], ['peak', '/map-peak.webp']]) {
    const img = new Image();
    img.src = src;
    sprites[name] = img;
  }
  const ready = (img) => img.complete && img.naturalWidth > 0;

  function inside(ring, x, y) {
    let odd = false;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if ((ring[i + 1] > y) !== (ring[j + 1] > y) && x < (ring[j] - ring[i]) * (y - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) odd = !odd;
    }
    return odd;
  }
  const area = (ring) => {
    let sum = 0;
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) sum += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
    return sum / 2;
  };
  const bounds = (ring) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      x0 = Math.min(x0, ring[i]);
      x1 = Math.max(x1, ring[i]);
      y0 = Math.min(y0, ring[i + 1]);
      y1 = Math.max(y1, ring[i + 1]);
    }
    return [x0, y0, x1, y1];
  };
  const path = (c, ring, close) => {
    c.moveTo(ring[0], ring[1]);
    for (let i = 2; i < ring.length; i += 2) c.lineTo(ring[i], ring[i + 1]);
    if (close) c.closePath();
  };
  const polygon = (c, points, fill) => {
    c.beginPath();
    path(c, points, true);
    c.fillStyle = fill;
    c.fill();
  };

  // ხაზის ის ნაწილები, რომლებიც ნახატის ფარგლებშია.
  function clip(line, w, h) {
    const parts = [];
    let part = null;
    for (let i = 2; i < line.length; i += 2) {
      const x = line[i - 2];
      const y = line[i - 1];
      const dx = line[i] - x;
      const dy = line[i + 1] - y;
      let from = 0;
      let to = 1;
      for (const [p, q] of [[-dx, x], [dx, w - x], [-dy, y], [dy, h - y]]) {
        if (!p) { if (q < 0) from = 2; } else if (p < 0) from = Math.max(from, q / p);
        else to = Math.min(to, q / p);
      }
      if (from >= to) { part = null; continue; }
      if (!part || from > 0) parts.push(part = [x + dx * from, y + dy * from]);
      part.push(x + dx * to, y + dy * to);
      if (to < 1) part = null;
    }
    return parts;
  }

  // ---- სცენის ხატვა ----
  // შედეგი: ორი ფენა (მიწა; შენობები, ხეები და წარწერები), მანქანების გზები და წყლის წერტილები.
  function paintScene(ground, above, scene) {
    const { cx, cy, zoom, w, h, lang, data, dark } = scene;
    const size = 256 * 2 ** zoom; // მთელი მსოფლიოს სიგანე პიქსელებში
    const ppm = size / (40075016 * Math.cos(latitude(cy) * Math.PI / 180));
    const toX = (dx, dy) => w / 2 + (dx * COS - dy * SIN) * size;
    const toY = (dx, dy) => h / 2 + (dx * SIN + dy * COS) * PITCH * size;
    const g = ground.getContext('2d');
    const a = above.getContext('2d');
    const dpr = ground.width / w;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    a.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = GROUND;
    g.fillRect(0, 0, w, h);
    a.clearRect(0, 0, w, h);

    // ყველა გეომეტრია ერთხელ გადაგვყავს ეკრანის (დაუხრელი სიმაღლის) კოორდინატებში.
    const found = {};
    for (const tile of data) {
      for (const [name, layer] of Object.entries(tile.layers)) {
        const list = (found[name] ||= []);
        const unit = 1 / (2 ** tile.z * layer.extent);
        const ox = tile.x / 2 ** tile.z - cx;
        const oy = tile.y / 2 ** tile.z - cy;
        for (const feature of layer.features) {
          const shapes = [];
          let visible = false;
          for (const source of feature.shapes) {
            const out = new Array(source.length);
            for (let i = 0; i < source.length; i += 2) {
              const dx = ox + source[i] * unit;
              const dy = oy + source[i + 1] * unit;
              out[i] = toX(dx, dy);
              out[i + 1] = toY(dx, dy);
            }
            const box = bounds(out);
            if (box[2] > -60 && box[0] < w + 60 && box[3] > -60 && box[1] < h + 160) visible = true;
            shapes.push(out);
          }
          if (visible) list.push({ tags: feature.tags, type: feature.type, shapes, tile, source: feature.shapes, extent: layer.extent });
        }
      }
    }
    const of = (name) => found[name] || [];
    const fillAll = (list, fill) => {
      if (!list.length) return;
      g.beginPath();
      for (const f of list) for (const ring of f.shapes) path(g, ring, true);
      g.fillStyle = fill;
      g.fill();
    };
    // ერთი პოლიგონის რგოლები ერთად ივსება, რომ „ხვრელები“ დარჩეს.
    const fillEach = (list, fill) => {
      g.fillStyle = fill;
      for (const f of list) {
        g.beginPath();
        for (const ring of f.shapes) path(g, ring, true);
        g.fill();
      }
    };
    const strokeAll = (lines, width, color, dash) => {
      if (!lines.length || width <= 0) return;
      g.beginPath();
      for (const line of lines) path(g, line, false);
      g.lineWidth = width;
      g.strokeStyle = color;
      g.lineCap = dash ? 'butt' : 'round';
      g.lineJoin = 'round';
      g.setLineDash(dash || []);
      g.stroke();
      g.setLineDash([]);
    };
    const polygons = (list) => list.filter((f) => f.type === 3);
    const lines = (list) => list.filter((f) => f.type === 2).flatMap((f) => f.shapes);

    // ---- მიწა ----
    const landuse = polygons(of('landuse'));
    const cover = polygons(of('landcover'));
    const kind = (list, ...names) => list.filter((f) => names.includes(f.tags.class));
    fillEach(kind(landuse, 'residential', 'suburb', 'neighbourhood'), '#DEC09A');
    fillEach(kind(landuse, 'commercial', 'industrial', 'retail', 'railway'), '#D9BB9A');
    fillEach(kind(cover, 'farmland'), '#D3BE84');
    fillEach(kind(cover, 'sand', 'rock'), '#E7CFA0');
    fillEach(kind(cover, 'ice'), '#EEF1EC');
    const grass = [...kind(cover, 'grass', 'wetland'), ...polygons(of('park')), ...kind(landuse, 'cemetery', 'pitch', 'playground', 'stadium')];
    fillEach(grass, '#ADB26C');
    const wood = kind(cover, 'wood');
    fillEach(wood, '#A2A964');

    const water = polygons(of('water'));
    g.beginPath();
    for (const f of water) for (const ring of f.shapes) path(g, ring, true);
    g.lineWidth = Math.max(2, 4 * ppm);
    g.strokeStyle = '#EFDDBB';
    g.stroke();
    // ვიწრო წყალი ხაზით; განიერს თავისი ფართობი ფარავს.
    const streams = of('waterway').filter((f) => f.type === 2 && f.tags.brunnel !== 'tunnel');
    const wide = (f) => (f.tags.class === 'river' ? 14 : f.tags.class === 'canal' ? 9 : 4);
    for (const f of streams) strokeAll(f.shapes, Math.max(1.2, wide(f) * ppm) + Math.max(1.5, 2.5 * ppm), '#EFDDBB');
    for (const f of streams) strokeAll(f.shapes, Math.max(1.2, wide(f) * ppm), '#4F9092');
    fillEach(water, '#4F9092');

    // ---- გზები ----
    const ways = of('transportation').filter((f) => f.type === 2 && f.tags.brunnel !== 'tunnel');
    const roadClass = (f) => (ROADS[f.tags.class] ? f.tags.class : f.tags.class === 'busway' ? 'service' : null);
    const roadWidth = (name) => Math.max(ROADS[name][0] * ppm, ROADS[name][1]);
    const byClass = (list) => ORDER.map((name) => [name, list.filter((f) => roadClass(f) === name).flatMap((f) => f.shapes)])
      .filter(([name]) => zoom >= (name === 'track' || name === 'service' ? 14.5 : name === 'minor' ? 12.5 : name === 'tertiary' ? 10.5 : 0));
    const flat = byClass(ways.filter((f) => f.tags.brunnel !== 'bridge'));
    const bridges = byClass(ways.filter((f) => f.tags.brunnel === 'bridge'));
    const paths = lines(ways.filter((f) => f.tags.class === 'path'));
    const roads = (groups, bridge) => {
      for (const [name, list] of groups) {
        const width = roadWidth(name);
        if (bridge) strokeAll(list, width * 1.5 + 4, 'rgba(90,60,35,.25)');
        strokeAll(list, width + Math.max(1.2, Math.min(7 * ppm, 16)), bridge ? '#F7EACF' : '#EFDCBB');
      }
      for (const [name, list] of groups) strokeAll(list, roadWidth(name), ROADS[name][2]);
      if (zoom >= 16) {
        for (const [name, list] of groups) {
          if (ROADS[name][0] >= 11) strokeAll(list, Math.max(1, 0.28 * ppm), '#F8EBD2', [4 * ppm, 4 * ppm]);
        }
      }
    };
    if (zoom >= 15.5) strokeAll(paths, Math.max(1.5, 2.2 * ppm), '#F1E0C0', [2.5 * ppm, 1.6 * ppm]);
    roads(flat, false);
    // გადასასვლელები: სადაც სამი ან მეტი ქუჩა ხვდება.
    if (zoom >= 16.3) {
      const nodes = new Map();
      for (const [name, list] of flat) {
        if (ROADS[name][0] < 8) continue;
        for (const line of list) {
          for (let i = 0; i < line.length; i += 2) {
            const key = `${Math.round(line[i] / 2)},${Math.round(line[i + 1] / 2)}`;
            let node = nodes.get(key);
            if (!node) nodes.set(key, node = { x: line[i], y: line[i + 1], arms: new Map() });
            for (const j of [i - 2, i + 2]) {
              if (j < 0 || j >= line.length) continue;
              const dx = line[j] - line[i];
              const dy = line[j + 1] - line[i + 1];
              const len = Math.hypot(dx, dy);
              if (len > 1) node.arms.set(Math.round(Math.atan2(dy, dx) * 6), [dx / len, dy / len, len, roadWidth(name)]);
            }
          }
        }
      }
      g.strokeStyle = '#FBF1DC';
      g.lineCap = 'butt';
      for (const node of nodes.values()) {
        if (node.arms.size < 3 || node.x < 0 || node.x > w || node.y < 0 || node.y > h) continue;
        const most = Math.max(...[...node.arms.values()].map((arm) => arm[3]));
        for (const [ux, uy, len, width] of node.arms.values()) {
          const away = most * 0.62 + 3 * ppm;
          if (len < away + 2 * ppm) continue;
          g.lineWidth = 2.6 * ppm;
          g.setLineDash([0.6 * ppm, 0.55 * ppm]);
          g.beginPath();
          g.moveTo(node.x + ux * away - uy * width * 0.44, node.y + uy * away + ux * width * 0.44);
          g.lineTo(node.x + ux * away + uy * width * 0.44, node.y + uy * away - ux * width * 0.44);
          g.stroke();
        }
      }
      g.setLineDash([]);
    }
    const rail = lines(ways.filter((f) => f.tags.class === 'rail'));
    if (zoom >= 12) {
      strokeAll(rail, Math.max(1.5, 3 * ppm), '#A58C74');
      strokeAll(rail, Math.max(0.8, 1.6 * ppm), '#EAD9BC', [3 * ppm + 2, 3 * ppm + 2]);
    }
    roads(bridges, true);

    // ---- შენობები ----
    const things = []; // სიღრმით დალაგებული: ჯერ შორი, მერე ახლო
    const taken = new Map(); // ბადე: სად დგას შენობა, რომ ხე შიგ არ ამოვიდეს
    const cells = (box, visit) => {
      for (let i = Math.floor(box[0] / 40); i <= Math.floor(box[2] / 40); i++) {
        for (let j = Math.floor(box[1] / 40); j <= Math.floor(box[3] / 40); j++) visit(`${i},${j}`);
      }
    };
    const covered = (x, y) => (taken.get(`${Math.floor(x / 40)},${Math.floor(y / 40)}`) || [])
      .some((b) => x > b[0] - 4 && x < b[2] + 4 && y > b[1] - 4 && y < b[3] + 4);
    if (zoom >= 14) {
      const grow = Math.min(1, (zoom - 14) / 1.2); // მიახლოებისას შენობები „ამოიზრდება“
      for (const f of of('building')) {
        if (f.type !== 3 || f.tags.hide_3d) continue;
        let group = null;
        const groups = [];
        f.shapes.forEach((ring, i) => {
          const signed = area(f.source[i]);
          if (signed > 0 || !group) groups.push(group = { rings: [], source: f.source[i] });
          group.rings.push(ring);
        });
        for (const one of groups) {
          // ფილის კიდეზე გადაჭრილი შენობა მხოლოდ ერთ ფილაში იხატება.
          const raw = bounds(one.source);
          const mx = (raw[0] + raw[2]) / 2;
          const my = (raw[1] + raw[3]) / 2;
          if (mx < 0 || my < 0 || mx >= f.extent || my >= f.extent) continue;
          const box = bounds(one.rings[0]);
          if (box[2] < -20 || box[0] > w + 20 || box[3] < -20 || box[1] > h + 160) continue;
          cells(box, (key) => (taken.get(key) || taken.set(key, []).get(key)).push(box));
          const unit = size / (2 ** f.tile.z * f.extent);
          // ფილის კოორდინატებიდან (z14) სტაბილური „შემთხვევითობა“.
          const seed = hash(f.tile.x * 8192 + Math.round(mx), f.tile.y * 8192 + Math.round(my));
          const footprint = Math.abs(area(one.source)) * unit * unit / (ppm * ppm);
          let metres = Number(f.tags.render_height) || 5;
          if (metres <= 5) metres = 3.5 + seed * 3.5;
          things.push({ depth: box[3], type: 'building', rings: one.rings, box, seed, footprint,
            height: metres * ppm * LIFT * (0.35 + 0.65 * grow), base: (Number(f.tags.render_min_height) || 0) * ppm * LIFT, metres });
        }
      }
    }

    // ---- ხეები ----
    let trees = 0;
    const MOST = 2200;
    // გზის მონაკვეთების ბადე: ხე სავალ ნაწილზე რომ არ დაირგოს.
    const lanes = new Map();
    if (zoom >= 14.5) {
      for (const [name, list] of [...flat, ...bridges]) {
        const reach = roadWidth(name) / 2 + 2.2 * ppm;
        for (const line of list) {
          for (let i = 2; i < line.length; i += 2) {
            const part = [line[i - 2], line[i - 1], line[i], line[i + 1], reach];
            const box = [Math.max(-40, Math.min(part[0], part[2]) - reach), Math.max(-40, Math.min(part[1], part[3]) - reach),
              Math.min(w + 40, Math.max(part[0], part[2]) + reach), Math.min(h + 60, Math.max(part[1], part[3]) + reach)];
            if (box[0] <= box[2] && box[1] <= box[3]) cells(box, (key) => (lanes.get(key) || lanes.set(key, []).get(key)).push(part));
          }
        }
      }
    }
    const onRoad = (x, y) => (lanes.get(`${Math.floor(x / 40)},${Math.floor(y / 40)}`) || []).some(([ax, ay, bx, by, reach]) => {
      const dx = bx - ax;
      const dy = by - ay;
      const at = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(x - ax - dx * at, y - ay - dy * at) < reach;
    });
    const inWater = (x, y) => water.some((f) => f.shapes.reduce((odd, ring) => odd !== inside(ring, x, y), false));
    const tree = (x, y, scale) => {
      if (trees >= MOST || x < -20 || x > w + 20 || y < -20 || y > h + 40 || covered(x, y) || onRoad(x, y) || inWater(x, y)) return;
      trees++;
      things.push({ depth: y, type: 'tree', x, y, size: scale });
    };
    if (zoom >= 14.5) {
      const plant = (list, spacing, chance, scale) => {
        const step = spacing * ppm / size; // ბადის უჯრა მსოფლიოს კოორდინატებში
        for (const f of list) {
          const box = bounds(f.shapes.flat());
          // ეკრანის ხილული ნაწილის უჯრები (შებრუნებული დახრა).
          const back = (sx, sy) => {
            const rx = (sx - w / 2) / size;
            const ry = (sy - h / 2) / PITCH / size;
            return [cx + rx * COS + ry * SIN, cy - rx * SIN + ry * COS];
          };
          const x0 = Math.max(box[0], -10);
          const x1 = Math.min(box[2], w + 10);
          const y0 = Math.max(box[1], -10);
          const y1 = Math.min(box[3], h + 30);
          if (x0 >= x1 || y0 >= y1) continue;
          const corners = [back(x0, y0), back(x1, y0), back(x0, y1), back(x1, y1)];
          const us = corners.map((p) => p[0]);
          const vs = corners.map((p) => p[1]);
          for (let i = Math.floor(Math.min(...us) / step); i <= Math.max(...us) / step && trees < MOST; i++) {
            for (let j = Math.floor(Math.min(...vs) / step); j <= Math.max(...vs) / step; j++) {
              if (hash(i, j) > chance) continue;
              const u = (i + 0.1 + 0.8 * hash(j, i)) * step - cx;
              const v = (j + 0.1 + 0.8 * hash(i + 7, j - 3)) * step - cy;
              const x = toX(u, v);
              const y = toY(u, v);
              if (f.shapes.reduce((odd, ring) => odd !== inside(ring, x, y), false)) tree(x, y, scale * (0.75 + 0.5 * hash(i - 5, j + 11)));
            }
          }
        }
      };
      plant(wood, 9, 0.9, 13);
      plant(grass.filter((f) => !['pitch', 'stadium'].includes(f.tags.class)), 11, 0.7, 11);
      if (zoom >= 15.5) plant(kind(landuse, 'residential', 'suburb', 'neighbourhood'), 15, 0.34, 9);
    }
    if (zoom >= 16) {
      // ქუჩის ხეები ტროტუარის გასწვრივ.
      const gap = 13 * ppm;
      for (const [name, list] of flat) {
        if (!['minor', 'tertiary', 'secondary', 'primary'].includes(name)) continue;
        const off = roadWidth(name) / 2 + 4.5 * ppm;
        for (const line of list) {
          let walked = gap / 2;
          for (let i = 2; i < line.length; i += 2) {
            const dx = line[i] - line[i - 2];
            const dy = line[i + 1] - line[i - 1];
            const len = Math.hypot(dx, dy);
            for (; walked < len; walked += gap) {
              for (const side of [1, -1]) {
                const x = line[i - 2] + dx * walked / len - dy / len * off * side;
                const y = line[i - 1] + dy * walked / len + dx / len * off * side;
                if (hash(Math.round(walked), i * side) < 0.75) tree(x, y, 7.5);
              }
            }
            walked -= len;
          }
        }
      }
    }
    if (zoom >= 16) {
      // პარკებში სკამი ფარნით.
      let benches = 0;
      for (const f of grass) {
        if (benches >= 6) break;
        const ring = f.shapes[0];
        const box = bounds(ring);
        const x = (box[0] + box[2]) / 2;
        const y = (box[1] + box[3]) / 2;
        if ((box[2] - box[0]) < 40 * ppm || !inside(ring, x, y) || covered(x, y) || onRoad(x, y)) continue;
        things.push({ depth: y, type: 'bench', x, y, size: 13 });
        benches++;
      }
    }
    if (zoom >= 10 && zoom < 15) {
      for (const f of of('mountain_peak')) {
        if (f.type === 1 && f.shapes[0]) things.push({ depth: f.shapes[0][1], type: 'peak', x: f.shapes[0][0], y: f.shapes[0][1], size: 14 + zoom * 2 });
      }
    }
    things.sort((p, q) => p.depth - q.depth);

    // ჩრდილები მიწაზე.
    g.fillStyle = 'rgba(96,60,32,.2)';
    for (const t of things) {
      if (t.type === 'building') {
        const dx = Math.min(t.height * 0.6, 40);
        g.beginPath();
        for (let r = 0; r < 1; r++) path(g, t.rings[r].map((v, i) => v + (i % 2 ? dx * 0.35 : dx)), true);
        g.fill();
      } else if (t.type === 'tree') {
        g.beginPath();
        g.ellipse(t.x + t.size * ppm * 0.25, t.y + 1, t.size * ppm * 0.36, t.size * ppm * 0.17, 0, 0, 7);
        g.fill();
      }
    }

    for (const t of things) {
      if (t.type === 'building') building(a, t, ppm, zoom);
      else {
        const img = sprites[t.type];
        const wide = t.type === 'peak' ? t.size * 2 : t.size * ppm;
        if (!ready(img)) {
          if (t.type === 'tree') {
            a.fillStyle = '#8A9A55';
            a.beginPath();
            a.arc(t.x, t.y - wide * 0.55, wide * 0.4, 0, 7);
            a.fill();
          }
          continue;
        }
        const tall = wide * img.naturalHeight / img.naturalWidth;
        a.drawImage(img, t.x - wide / 2, t.y - tall * 0.9, wide, tall);
      }
    }

    labels(a, found, { zoom, w, h, lang, dark });

    // ---- მოძრაობისთვის: ქუჩების ხაზები და წყლის წერტილები მსოფლიოს კოორდინატებში ----
    const world = (x, y) => {
      const rx = (x - w / 2) / size;
      const ry = (y - h / 2) / PITCH / size;
      return [cx + rx * COS + ry * SIN, cy - rx * SIN + ry * COS];
    };
    const routes = [];
    if (zoom >= 15.3) {
      for (const [name, list] of flat) {
        if (ROADS[name][0] < 8) continue;
        for (const line of list) {
          for (const part of clip(line, w, h)) {
            const points = [];
            let length = 0;
            for (let i = 0; i < part.length; i += 2) {
              points.push(world(part[i], part[i + 1]));
              if (i) length += Math.hypot(part[i] - part[i - 2], part[i + 1] - part[i - 1]);
            }
            if (length > 45 * ppm) routes.push({ points, length, lane: roadWidth(name) / size / 4 });
          }
        }
      }
    }
    const ripples = [];
    if (zoom >= 13) {
      for (let y = 14; y < h; y += 38) {
        for (let x = 14; x < w; x += 46) {
          const px = x + (hash(x, y) - 0.5) * 34;
          const py = y + (hash(y, x) - 0.5) * 28;
          if (water.some((f) => f.shapes.reduce((odd, ring) => odd !== inside(ring, px, py), false))) ripples.push([...world(px, py), hash(x + 1, y) * 7]);
        }
      }
    }
    return { routes, ripples, ppm: ppm / size, counts: `${things.filter((t) => t.type === 'building').length} ${trees} ${routes.length}` };
  }

  function building(c, t, ppm, zoom) {
    const pick = Math.floor(t.seed * 997) % WALLS.length;
    const [lit, shade] = WALLS[pick];
    const lift = t.base;
    const top = t.height;
    const house = t.metres < 9 && t.footprint < 260 && t.rings.length === 1;
    // მხოლოდ მაყურებლისკენ მიბრუნებული კედლები (გარე რგოლი საათის ისრის მიხედვითაა).
    const walls = [];
    for (const ring of t.rings) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const x0 = ring[j];
        const y0 = ring[j + 1];
        const x1 = ring[i];
        const y1 = ring[i + 1];
        const dx = x1 - x0;
        const dy = (y1 - y0) / PITCH;
        if (dx >= 0) continue; // ნორმალი (dy, -dx) ზემოთ იყურება
        walls.push({ x0, y0, x1, y1, side: dy, len: Math.hypot(dx, dy) });
      }
    }
    walls.sort((p, q) => (p.y0 + p.y1) - (q.y0 + q.y1));
    for (const wall of walls) {
      const color = wall.side > 0 ? shade : lit;
      polygon(c, [wall.x0, wall.y0 - lift, wall.x1, wall.y1 - lift, wall.x1, wall.y1 - top, wall.x0, wall.y0 - top], color);
      c.strokeStyle = color;
      c.lineWidth = 0.6;
      c.stroke();
      // ფანჯრები: სართული ≈3 მ, ფანჯარა ყოველ ≈3.5 მ-ში.
      const floor = 3.1 * ppm * LIFT;
      if (zoom < 16 || floor < 3.2 || wall.len < 5 * ppm) continue;
      const columns = Math.min(14, Math.floor(wall.len / (3.4 * ppm)));
      const floors = Math.min(24, Math.floor((top - lift) / floor));
      c.fillStyle = wall.side > 0 ? '#6C6F70' : '#7D95A0';
      c.beginPath();
      for (let col = 0; col < columns; col++) {
        const u0 = (col + 0.28) / columns;
        const u1 = (col + 0.72) / columns;
        for (let row = 0; row < floors; row++) {
          const y = lift + row * floor + floor * 0.28;
          const tall = floor * 0.46;
          const ax = wall.x0 + (wall.x1 - wall.x0) * u0;
          const ay = wall.y0 + (wall.y1 - wall.y0) * u0;
          const bx = wall.x0 + (wall.x1 - wall.x0) * u1;
          const by = wall.y0 + (wall.y1 - wall.y0) * u1;
          c.moveTo(ax, ay - y);
          c.lineTo(bx, by - y);
          c.lineTo(bx, by - y - tall);
          c.lineTo(ax, ay - y - tall);
          c.closePath();
        }
      }
      c.fill();
    }

    const roof = t.rings.map((ring) => ring.map((v, i) => (i % 2 ? v - top : v)));
    // პატარა სახლს კრამიტის ორფერდა სახურავი აქვს.
    const corners = roof[0].length / 2;
    if (house && (corners === 4 || (corners === 5 && Math.hypot(roof[0][0] - roof[0][8], roof[0][1] - roof[0][9]) < 1)) && t.seed < 0.75) {
      const p = [0, 1, 2, 3].map((i) => [roof[0][i * 2], roof[0][i * 2 + 1]]);
      const span = (i, j) => Math.hypot(p[i][0] - p[j][0], (p[i][1] - p[j][1]) / PITCH);
      const [q0, q1, q2, q3] = span(0, 1) >= span(1, 2) ? p : [p[1], p[2], p[3], p[0]];
      const rise = Math.min(3.2 * ppm, span(0, 1) * 0.5, span(1, 2) * 0.5) * LIFT;
      const r0 = [(q0[0] + q3[0]) / 2, (q0[1] + q3[1]) / 2 - rise]; // კეხი გრძელი გვერდის გასწვრივ
      const r1 = [(q1[0] + q2[0]) / 2, (q1[1] + q2[1]) / 2 - rise];
      const red = Math.floor(t.seed * 31) % TILES_RED.length;
      const slopes = [[q0, q1, r1, r0], [q3, q2, r1, r0]].sort((m, n) => (m[0][1] + m[1][1]) - (n[0][1] + n[1][1]));
      const gables = [[q0, q3, r0], [q1, q2, r1]].sort((m, n) => (m[0][1] + m[1][1]) - (n[0][1] + n[1][1]));
      polygon(c, slopes[0].flat(), TILES_RED[(red + 1) % 3]);
      polygon(c, gables[0].flat(), shade);
      polygon(c, slopes[1].flat(), TILES_RED[red]);
      polygon(c, gables[1].flat(), lit);
      c.beginPath();
      c.moveTo(r0[0], r0[1]);
      c.lineTo(r1[0], r1[1]);
      c.strokeStyle = '#E8A67A';
      c.lineWidth = Math.max(1, 0.3 * ppm);
      c.stroke();
      return;
    }
    const color = house && t.seed > 0.88 ? '#D9966C' : ROOFS[Math.floor(t.seed * 631) % ROOFS.length];
    c.beginPath();
    for (const ring of roof) path(c, ring, true);
    c.fillStyle = color;
    c.fill('evenodd');
    c.strokeStyle = '#FFF7E6';
    c.lineWidth = Math.max(0.8, Math.min(2.5, 0.5 * ppm));
    c.stroke();
    // სახურავის დეტალები: ზედა ნაგებობა და გამწვანება.
    if (zoom < 16 || t.footprint < 90) return;
    const ring = roof[0];
    const box = bounds(ring);
    const x = (box[0] + box[2]) / 2;
    const y = (box[1] + box[3]) / 2;
    if (!inside(ring, x, y)) return;
    const s = Math.min(4.5 * ppm, Math.sqrt(t.footprint) * ppm * 0.22);
    const cube = (bx, by, side, up) => {
      const q = [[bx - side * COS, by - side * SIN * PITCH], [bx + side * SIN, by - side * COS * PITCH],
        [bx + side * COS, by + side * SIN * PITCH], [bx - side * SIN, by + side * COS * PITCH]];
      polygon(c, [...q[0], ...q[3], q[3][0], q[3][1] - up, q[0][0], q[0][1] - up], lit);
      polygon(c, [...q[3], ...q[2], q[2][0], q[2][1] - up, q[3][0], q[3][1] - up], shade);
      polygon(c, q.flatMap(([px, py]) => [px, py - up]), '#FBF0DA');
    };
    if (t.seed > 0.35) cube(x, y, s, s * 0.7);
    if (t.metres > 14 && t.seed < 0.5 && ready(sprites.tree)) {
      for (let i = 0; i < 3; i++) c.drawImage(sprites.tree, x - s * 2 + i * s * 1.4, y - s * 0.4 + (i % 2) * s * 0.4, s * 1.5, s * 1.6);
    }
  }

  // ---- წარწერები ----
  const LABEL_FONT = "'Noto Sans Georgian','Inter',system-ui,sans-serif";
  function labels(c, found, { zoom, w, h, lang }) {
    const used = [];
    const names = new Set();
    const free = (box) => !used.some((u) => box[0] < u[2] && box[2] > u[0] && box[1] < u[3] && box[3] > u[1]);
    const named = (tags) => tags[`name:${lang}`] || tags.name || tags.name_int || '';
    const text = (value, x, y, px, color, angle) => {
      c.font = `700 ${px}px ${LABEL_FONT}`;
      const width = c.measureText(value).width;
      const reach = angle == null ? [width / 2, px] : [Math.abs(Math.cos(angle)) * width / 2 + px / 2, Math.abs(Math.sin(angle)) * width / 2 + px / 2];
      const box = [x - reach[0], y - reach[1], x + reach[0], y + reach[1]];
      if (box[2] < 0 || box[0] > w || box[3] < 0 || box[1] > h || !free(box)) return false;
      used.push(box);
      c.save();
      c.translate(x, y);
      if (angle) c.rotate(angle);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      c.lineWidth = 3.5;
      c.strokeStyle = 'rgba(255,246,228,.95)';
      c.strokeText(value, 0, 0);
      c.fillStyle = color;
      c.fillText(value, 0, 0);
      c.restore();
      return true;
    };
    const SIZES = { country: 16, state: 13, city: 17, town: 15, village: 13.5, suburb: 12.5, neighbourhood: 12, hamlet: 11.5 };
    const places = (found.place || []).filter((f) => f.type === 1 && SIZES[f.tags.class])
      .sort((p, q) => SIZES[q.tags.class] - SIZES[p.tags.class] || (p.tags.rank || 99) - (q.tags.rank || 99));
    for (const f of places) {
      const cls = f.tags.class;
      if ((zoom > 15 && (cls === 'city' || cls === 'town' || cls === 'country' || cls === 'state')) || (zoom < 12 && (cls === 'suburb' || cls === 'neighbourhood' || cls === 'hamlet'))) continue;
      const value = named(f.tags);
      if (!value || names.has(value)) continue;
      if (text(value, f.shapes[0][0], f.shapes[0][1], SIZES[cls], '#4A2E6E')) names.add(value);
    }
    if (zoom >= 13) {
      for (const layer of ['transportation_name', 'water_name', 'waterway']) {
        for (const f of found[layer] || []) {
          const value = named(f.tags);
          if (!value || names.has(value) || (layer === 'transportation_name' && zoom < 15 && !['motorway', 'trunk', 'primary', 'secondary'].includes(f.tags.class))) continue;
          const color = layer === 'transportation_name' ? '#5C4334' : '#1F6567';
          if (f.type === 1) {
            if (text(value, f.shapes[0][0], f.shapes[0][1], 12, color)) names.add(value);
            continue;
          }
          // ყველაზე გრძელი მონაკვეთის შუაში, ქუჩის გასწვრივ.
          let best = null;
          for (const line of f.shapes) {
            for (let i = 2; i < line.length; i += 2) {
              const len = Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]);
              const x = (line[i] + line[i - 2]) / 2;
              const y = (line[i + 1] + line[i - 1]) / 2;
              if (x > 30 && x < w - 30 && y > 30 && y < h - 30 && (!best || len > best.len)) best = { len, x, y, angle: Math.atan2(line[i + 1] - line[i - 1], line[i] - line[i - 2]) };
            }
          }
          if (!best || best.len < value.length * 4) continue;
          let angle = best.angle;
          if (angle > Math.PI / 2) angle -= Math.PI;
          if (angle < -Math.PI / 2) angle += Math.PI;
          if (text(value, best.x, best.y, 11, color, angle)) names.add(value);
        }
      }
    }
  }

  // ---- რუკა ეკრანზე ----
  return function create({ lang = 'ka', onError = () => {} } = {}) {
    const canvas = el('canvas', { className: 'city', role: 'img' });
    const marks = el('div', { className: 'marks' });
    const credit = el('a', { className: 'mapcredit', href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' },
      'OpenFreeMap © OpenMapTiles © OpenStreetMap');
    const box = el('div', { className: 'map' }, canvas, marks, credit);
    const ground = document.createElement('canvas');
    const above = document.createElement('canvas');
    const [startX, startY] = mercator(41.69385, 44.80152); // თბილისი
    const map = { box, x: startX, y: startY, zoom: 17, pins: [] };
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let cache = null; // ბოლოს დახატული სცენა
    let stale = true;
    let timer = 0;
    let frame = 0;
    let last = 0;
    let alive = true;
    let failed = false;
    let cars = [];
    const dpr = () => Math.min(2, window.devicePixelRatio || 1);
    const size = (zoom) => 256 * 2 ** zoom;

    function wanted(w, h) {
      const z = Math.max(0, Math.min(14, Math.floor(map.zoom)));
      const n = 2 ** z;
      const s = size(map.zoom);
      const us = [];
      const vs = [];
      // ქვემოთ ცოტა მეტი: ეკრანს გარეთ მდგარი მაღალი შენობა მაინც ჩანს.
      for (const [sx, sy] of [[0, 0], [w, 0], [0, h + 120], [w, h + 120]]) {
        const rx = (sx - w / 2) / s;
        const ry = (sy - h / 2) / PITCH / s;
        us.push(map.x + rx * COS + ry * SIN);
        vs.push(map.y - rx * SIN + ry * COS);
      }
      const list = [];
      for (let x = Math.floor(Math.min(...us) * n); x <= Math.floor(Math.max(...us) * n); x++) {
        for (let y = Math.max(0, Math.floor(Math.min(...vs) * n)); y <= Math.min(n - 1, Math.floor(Math.max(...vs) * n)); y++) list.push([z, x, y]);
      }
      return list.slice(0, 40);
    }

    function render() {
      clearTimeout(timer);
      timer = 0;
      if (!alive) return;
      const vw = box.clientWidth;
      const vh = box.clientHeight;
      if (!vw || !vh) return;
      const w = Math.round(vw * 1.5);
      const h = Math.round(vh * 1.4);
      const data = [];
      let missing = 0;
      for (const [z, x, y] of wanted(w, h)) {
        const n = 2 ** z;
        const tile = loadTile(z, ((x % n) + n) % n, y, (loaded) => {
          if (!alive) return;
          if (loaded) later(120);
          else if (!failed) { failed = true; onError(); }
        });
        if (tile) data.push({ z, x, y, layers: tile });
        else missing++;
      }
      // სანამ ყველა ფილა მოვა, ძველ სურათს ვტოვებთ.
      if (missing && !data.length && cache) return;
      const ratio = dpr();
      for (const c of [ground, above]) {
        if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
          c.width = Math.round(w * ratio);
          c.height = Math.round(h * ratio);
        }
      }
      const scene = paintScene(ground, above, { cx: map.x, cy: map.y, zoom: map.zoom, w, h, lang, data });
      cache = { x: map.x, y: map.y, zoom: map.zoom, w, h, ...scene };
      stale = false;
      box.dataset.tiles = String(data.length);
      box.dataset.ready = String(!missing);
      box.dataset.counts = scene.counts; // შენობა, ხე, ქუჩა
      // გრძელ ქუჩებს მეტი მანქანა ხვდება.
      const routes = scene.routes.sort((p, q) => q.length - p.length).slice(0, 14);
      cars = routes.flatMap((route, i) => [0, 1].map((n) => ({ route, at: hash(i, n + 3), back: n === 1, color: CARS[(i * 2 + n) % CARS.length] })));
      compose(0);
    }
    function later(ms) {
      stale = true;
      clearTimeout(timer);
      timer = setTimeout(render, ms);
    }

    // შენახული სურათი + მანქანები და ტალღები.
    function compose(elapsed) {
      const w = box.clientWidth;
      const h = box.clientHeight;
      if (!cache || !w || !h) return;
      const ratio = dpr();
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      const c = canvas.getContext('2d');
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.fillStyle = GROUND;
      c.fillRect(0, 0, w, h);
      const k = 2 ** (map.zoom - cache.zoom);
      const s = size(map.zoom);
      const toX = (x, y) => w / 2 + ((x - map.x) * COS - (y - map.y) * SIN) * s;
      const toY = (x, y) => h / 2 + ((x - map.x) * SIN + (y - map.y) * COS) * PITCH * s;
      const left = toX(cache.x, cache.y) - cache.w * k / 2;
      const top = toY(cache.x, cache.y) - cache.h * k / 2;
      c.drawImage(ground, left, top, cache.w * k, cache.h * k);

      const t = last / 1000;
      if (cache.ripples.length) {
        c.strokeStyle = '#CDE9E2';
        c.lineWidth = 1.4;
        c.lineCap = 'round';
        for (const [x, y, phase] of cache.ripples) {
          const wave = Math.sin(t * 1.4 + phase);
          if (wave <= 0) continue;
          const px = toX(x, y) + wave * 4;
          const py = toY(x, y);
          c.globalAlpha = wave * 0.7;
          c.beginPath();
          c.moveTo(px - 5, py);
          c.quadraticCurveTo(px, py - 3, px + 5, py);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      const ppm = cache.ppm * s;
      for (const car of cars) {
        const points = car.route.points.map(([x, y]) => [toX(x, y), toY(x, y)]);
        const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
        const total = lengths.reduce((sum, v) => sum + v, 0);
        if (total < 1) continue;
        car.at = (car.at + elapsed * 9 * ppm / total) % 1;
        let walk = (car.back ? 1 - car.at : car.at) * total;
        let i = 0;
        while (i < lengths.length - 1 && walk > lengths[i]) walk -= lengths[i++];
        const u = lengths[i] ? Math.min(1, walk / lengths[i]) : 0;
        let angle = Math.atan2(points[i + 1][1] - points[i][1], points[i + 1][0] - points[i][0]);
        if (car.back) angle += Math.PI;
        const lane = car.route.lane * s;
        const x = points[i][0] + (points[i + 1][0] - points[i][0]) * u - Math.sin(angle) * lane;
        const y = points[i][1] + (points[i + 1][1] - points[i][1]) * u + Math.cos(angle) * lane;
        if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
        const long = Math.max(12, Math.min(22, 8 * ppm));
        const wide = long * 0.56;
        const body = (dy, color, l, wid) => {
          c.save();
          c.translate(x, y - dy);
          c.rotate(angle);
          c.fillStyle = color;
          c.beginPath();
          c.roundRect(-l / 2, -wid / 2, l, wid, wid * 0.42);
          c.fill();
          c.restore();
        };
        body(-1.5, 'rgba(80,50,25,.28)', long * 1.08, wide * 1.1);
        body(wide * 0.15, car.color, long, wide);
        body(wide * 0.48, '#FBF3E4', long * 0.48, wide * 0.72);
      }
      c.drawImage(above, left, top, cache.w * k, cache.h * k);
      for (const pin of map.pins) {
        const [x, y] = mercator(pin.lat, pin.lon);
        pin.node.style.transform = `translate(${Math.round(toX(x, y))}px,${Math.round(toY(x, y))}px)`;
      }
    }

    // ხედი შეიცვალა: მაშინვე ძველ სურათს ვამოძრავებთ, ახალს — საჭიროებისას.
    map.draw = () => {
      if (!box.clientWidth) return;
      compose(0);
      if (!cache) return render();
      const s = size(map.zoom);
      const dx = ((map.x - cache.x) * COS - (map.y - cache.y) * SIN) * s;
      const dy = ((map.x - cache.x) * SIN + (map.y - cache.y) * COS) * PITCH * s;
      const k = 2 ** (map.zoom - cache.zoom);
      const outside = Math.abs(dx) > (cache.w * k - box.clientWidth) / 2 || Math.abs(dy) > (cache.h * k - box.clientHeight) / 2;
      if (outside && !timer) later(60);
      else if (map.zoom !== cache.zoom || Math.hypot(dx, dy) > 40 || stale) later(180);
    };
    map.go = (lat, lon, zoom = map.zoom) => {
      [map.x, map.y] = mercator(lat, lon);
      map.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
      map.draw();
    };
    // ცენტრი და ყველა წერტილი ეკრანზე; top/bottom — პანელების სიმაღლე.
    map.fit = (center, points, { top = 60, bottom = 170, zoom = 17 } = {}) => {
      const [x, y] = mercator(center.lat, center.lon);
      const w = box.clientWidth;
      const h = box.clientHeight - top - bottom;
      let best = zoom;
      for (const p of points) {
        const [px, py] = mercator(p.lat, p.lon);
        const rx = Math.abs((px - x) * COS - (py - y) * SIN);
        const ry = Math.abs((px - x) * SIN + (py - y) * COS) * PITCH;
        if (rx) best = Math.min(best, Math.log2(Math.max(40, w / 2 - 48) / rx / 256));
        if (ry) best = Math.min(best, Math.log2(Math.max(40, h / 2 - 44) / ry / 256));
      }
      map.zoom = Math.max(MIN_ZOOM, best);
      // ცენტრი ხილული არის შუაში.
      const down = (bottom - top) / 2 / PITCH / size(map.zoom);
      map.x = x + down * SIN;
      map.y = y + down * COS;
      map.draw();
    };
    map.zoomBy = (step, at) => {
      const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, map.zoom + step));
      if (zoom === map.zoom) return;
      if (at) {
        const r = box.getBoundingClientRect();
        const rx = at[0] - r.left - r.width / 2;
        const ry = (at[1] - r.top - r.height / 2) / PITCH;
        const shift = 1 / size(map.zoom) - 1 / size(zoom);
        map.x += (rx * COS + ry * SIN) * shift;
        map.y += (-rx * SIN + ry * COS) * shift;
      }
      map.zoom = zoom;
      map.draw();
    };
    map.pan = (dx, dy) => {
      const s = size(map.zoom);
      const ry = dy / PITCH;
      map.x -= (dx * COS + ry * SIN) / s;
      map.y = Math.max(0, Math.min(1, map.y - (-dx * SIN + ry * COS) / s));
      map.draw();
    };
    map.view = () => ({ lat: latitude(map.y), lon: map.x * 360 - 180, zoom: map.zoom });
    map.setPins = (pins) => {
      map.pins = pins;
      marks.replaceChildren(...pins.map((p) => p.node));
      compose(0);
    };

    // გადაადგილება ერთი თითით, მასშტაბი ორი თითით, ორმაგი შეხებით ან გორგოლაჭით.
    const fingers = new Map();
    let spread = 0;
    let tapped = 0;
    const pair = () => { const [a, b] = [...fingers.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]; };
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button, a')) return;
      box.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) [spread] = pair();
    });
    box.addEventListener('pointermove', (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 1) map.pan(e.clientX - was[0], e.clientY - was[1]);
      else if (fingers.size === 2 && spread) {
        const [now, middle] = pair();
        if (now) map.zoomBy(Math.log2(now / spread), middle);
        spread = now;
      }
    });
    for (const name of ['pointerup', 'pointercancel']) box.addEventListener(name, (e) => { fingers.delete(e.pointerId); spread = 0; });
    box.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, a') || Date.now() - tapped < 300) return;
      tapped = Date.now();
      map.zoomBy(1, [e.clientX, e.clientY]);
    });
    box.addEventListener('wheel', (e) => { e.preventDefault(); map.zoomBy(e.deltaY < 0 ? 0.25 : -0.25, [e.clientX, e.clientY]); }, { passive: false });

    const tick = (now) => {
      if (!alive) return;
      frame = requestAnimationFrame(tick);
      if (document.hidden || still.matches || now - last < 33 || (!cars.length && !cache?.ripples.length)) return;
      const elapsed = Math.min(0.1, (now - last) / 1000);
      last = now;
      compose(elapsed);
    };
    frame = requestAnimationFrame(tick);
    // სურათები (ხე, სკამი) თუ გვიან ჩაიტვირთა, თავიდან ვხატავთ.
    for (const img of Object.values(sprites)) if (!ready(img)) img.addEventListener('load', () => later(100), { once: true });
    document.fonts?.ready.then(() => alive && cache && later(100));
    map.refresh = () => { failed = false; later(0); };
    map.destroy = () => {
      alive = false;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
    return map;
  };
})();
