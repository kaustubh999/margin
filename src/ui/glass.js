// Liquid glass: shows the part of the screen that is behind this window, and bends it at the rim.
const RIM = 26; // px of glass that curves
const BEND = 74; // px the rim can pull the picture

const pane = document.querySelector('.glass');

// Draws, for every point near the edge, how strongly and which way the glass bends light there.
function shapeLens() {
  const w = Math.round(pane.offsetWidth / 2); // half size is plenty for something this smooth
  const h = Math.round(pane.offsetHeight / 2);
  const rim = RIM / 2;
  const radius = Math.min(parseFloat(getComputedStyle(pane).borderRadius) / 2, h / 2);
  const [bend, ring] = [new ImageData(w, h), new ImageData(w, h)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4;
      // Distance and direction to the edge of a rounded rectangle
      const cx = x + 0.5 - w / 2;
      const cy = y + 0.5 - h / 2;
      const qx = Math.abs(cx) - (w / 2 - radius);
      const qy = Math.abs(cy) - (h / 2 - radius);
      const corner = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const depth = radius - corner - Math.min(Math.max(qx, qy), 0);
      const curve = Math.max(0, 1 - Math.max(depth, 0) / rim) ** 2;
      let [nx, ny] = corner ? [Math.max(qx, 0) / corner, Math.max(qy, 0) / corner] : qx > qy ? [1, 0] : [0, 1];
      nx *= Math.sign(cx);
      ny *= Math.sign(cy);
      bend.data.set([128 - nx * curve * 127, 128 - ny * curve * 127, 0, 255], at);
      ring.data.set([0, 0, 0, 255 * Math.min(1, curve * 2.2)], at);
    }
  }
  const [bendUrl, ringUrl] = [bend, ring].map((image) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    canvas.getContext('2d').putImageData(image, 0, 0);
    return canvas.toDataURL();
  });
  const map = document.querySelector('#lens feImage');
  map.setAttribute('href', bendUrl);
  map.setAttribute('width', pane.offsetWidth);
  map.setAttribute('height', pane.offsetHeight);
  document.querySelector('#lens feDisplacementMap').setAttribute('scale', BEND);
  pane.style.setProperty('--ring', `url(${ringUrl})`);
}

// The strongest colour behind the glass becomes the colour of the liquid. A grey screen leaves it as it was.
async function takeColour(picture) {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: 48, height: 27 });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, 48, 27);
  const { data } = context.getImageData(0, 0, 48, 27);
  const strength = new Array(24).fill(0); // one for every 15 degrees of the colour wheel
  for (let i = 0; i < data.length; i += 4) {
    const [l, m, s] = [[0.4122, 0.5363, 0.0514], [0.2119, 0.6807, 0.1074], [0.0883, 0.2817, 0.63]]
      .map((k) => Math.cbrt(k.reduce((sum, v, j) => sum + v * (data[i + j] / 255) ** 2.2, 0)));
    const a = 1.978 * l - 2.4286 * m + 0.4506 * s;
    const b = 0.0259 * l + 0.7828 * m - 0.8087 * s;
    const chroma = Math.hypot(a, b);
    if (chroma > 0.04) strength[Math.floor(((Math.atan2(b, a) / Math.PI) * 12 + 24) % 24)] += chroma;
  }
  const best = strength.indexOf(Math.max(...strength));
  if (strength[best] > 1.5) document.documentElement.style.setProperty('--hue', best * 15 + 7);
}

let queued = 0;
new ResizeObserver(() => {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(shapeLens);
}).observe(pane);

margin.onEvent((e) => {
  if (e.type === 'behind') {
    pane.classList.toggle('plain', !e.image);
    pane.style.setProperty('--picture', e.image ? `url(${e.image})` : 'none');
    if (e.image) takeColour(e.image).catch(() => {});
    pane.style.setProperty('--w', `${e.width}px`);
    pane.style.setProperty('--h', `${e.height}px`);
  }
  if (e.type === 'place') {
    pane.style.setProperty('--x', `${e.x + pane.offsetLeft}px`);
    pane.style.setProperty('--y', `${e.y + pane.offsetTop}px`);
  }
  if (e.type === 'arrive') {
    pane.classList.remove('leaving', 'arriving');
    pane.getBoundingClientRect(); // restart the animation
    pane.classList.add('arriving');
  }
});
