import type { HallOfFame, Honoree } from '../shared/hall';
import { pawnSvg } from './game/looks';

export type Category = keyof HallOfFame;

export const themes = {
  champion: {
    title: 'Champion', color: '#ffc93c', dark: '#341533', mid: '#a84a16',
    light: '#ffba29', accent: '#ffdf64', cream: '#fff6de',
  },
  level: {
    title: 'Online Level', color: '#3ec1ff', dark: '#200d54', mid: '#5331be',
    light: '#9362ff', accent: '#75efff', cream: '#f5efff',
  },
  streak: {
    title: 'Online Streak', color: '#ff5a5f', dark: '#52102b', mid: '#c52a39',
    light: '#ff7535', accent: '#ffda58', cream: '#fff1da',
  },
};

function repeat(count: number, draw: (index: number) => string) {
  return Array.from({ length: count }, (_, i) => draw(i)).join('');
}

function pattern(key: Category) {
  if (key === 'champion') return repeat(24, i =>
    `<path transform="rotate(${i * 15} 540 811)" d="M540 811L450 -450H630Z" fill="#fff9bb" opacity=".14"/>`);
  if (key === 'level') return repeat(4, i =>
    `<ellipse cx="540" cy="805" rx="${501 + i * 65}" ry="${144 + i * 48}"
      transform="rotate(-25 540 805)" fill="none" stroke="#d9d2ff" stroke-width="3" opacity=".45"/>`);
  return repeat(2, i =>
    `<path transform="translate(${1080 * i} 0) scale(${1 - 2 * i} 1)" fill="#ffbd51" opacity=".46"
      d="M0 490Q10 700 116 799Q90 705 160 642Q131 790 240 925L341 1240H0Z"/>`);
}

// Measure the actual rig, including wide wings, hats and off-centre pets.
function portrait(entry: Honoree, color: string) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none';
  host.innerHTML = pawnSvg(color, entry.outfit.hat, { wear: entry.outfit });
  document.body.append(host);
  try {
    const svg = host.querySelector('svg')!;
    const { x, y, width, height } = svg.getBBox();
    const scale = Math.min(760 / width, 550 / height);
    return `<g transform="translate(540 810) scale(${scale}) translate(${-x-width/2} ${-y-height/2})">${svg.innerHTML}</g>`;
  } finally {
    host.remove();
  }
}

export async function renderCard(key: Category, entry: Honoree, now: number): Promise<File> {
  const { title, color, dark, mid, light, accent, cream } = themes[key];
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d')!;
  const art = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">
    <radialGradient id="sky" cx=".5" cy=".44" r=".95" gradientTransform="translate(0 .44) scale(1 .662) translate(0 -.44)">
      <stop stop-color="${accent}"/><stop offset=".37" stop-color="${light}"/>
      <stop offset=".625" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/>
    </radialGradient>
    <rect width="1080" height="1920" fill="url(#sky)"/>${pattern(key)}
    ${repeat(56, i => `<circle cx="${i*317%1080}" cy="${60+i*113%1170}" r="${2+i%4}" fill="white" opacity=".42"/>`)}
    <circle cx="540" cy="793" r="400" fill="#fff6cb" fill-opacity=".13" stroke="#fff" stroke-opacity=".37" stroke-width="4" stroke-dasharray="4 18"/>
    ${[[100,440,36],[938,524,47],[76,915,22],[969,1018,33],[870,652,14],[198,572,16],[985,359,16],[154,1051,18]]
      .map(([x,y,r]) => `<path transform="translate(${x} ${y}) scale(${r/40})" fill="#fff9cf"
        d="M0 -53Q5 -6 40 0Q5 6 0 53Q-5 6 -40 0Q-5 -6 0 -53"/>`).join('')}
    <path fill="${dark}" d="M0 1220 Q540 1010 1080 1220V1920H0Z"/>
    <path fill="${cream}" d="M0 1232 Q540 1022 1080 1232V1920H0Z"/>
    ${portrait(entry, color)}
  </svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(art);
  await image.decode();
  ctx.drawImage(image, 0, 0);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const font = (size: number) => { ctx.font = `900 ${size}px "Segoe UI", system-ui, sans-serif`; };
  const label = (text: string, y: number, size: number, fill: string, width = 900) => {
    font(size);
    ctx.fillStyle = fill;
    ctx.fillText(text, 540, y, width);
  };
  label('QUORIDOR PARTY', 174, 48, dark);
  label('QUORIDOR PARTY', 168, 48, 'white');
  label('—   H A L L   O F   F A M E   —', 270, 34, 'white');
  ctx.save();
  ctx.translate(540, 385);
  ctx.rotate(-Math.PI / 60);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 16;
  ctx.strokeStyle = dark;
  ctx.fillStyle = cream;
  font(128);
  const heading = '#1 ' + title;
  ctx.strokeText(heading, 0, 15, 820);
  ctx.strokeText(heading, 0, 0, 820);
  ctx.fillText(heading, 0, 0, 820);
  ctx.restore();

  ctx.save();
  ctx.translate(540, 1148);
  ctx.rotate(-Math.PI / 60);
  font(69);
  const width = Math.min(752, ctx.measureText(entry.name).width) + 130;
  ctx.beginPath();
  ctx.roundRect(-width / 2, -60, width, 120, 60);
  ctx.fillStyle = dark;
  ctx.fill();
  ctx.strokeStyle = cream;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.fillStyle = 'white';
  ctx.fillText(entry.name, 0, -4, 752);
  ctx.restore();

  const value = entry.value.toLocaleString('en-US');
  const unit = key === 'champion' ? 'ELO' : key === 'level' ? 'LEVEL' : entry.value === 1 ? 'DAY' : 'DAYS';
  font(60);
  const space = ctx.measureText(unit).width + 24;
  font(184);
  const digits = Math.min(900 - space, ctx.measureText(value).width);
  const direction = key === 'level' ? -1 : 1;
  ctx.fillStyle = dark;
  ctx.fillText(value, 540 - direction * space / 2, 1360, digits);
  font(60);
  ctx.fillStyle = mid;
  ctx.fillText(unit, 540 + direction * (digits + 24) / 2, 1407);
  const date = new Date(now).toLocaleDateString('en-GB', {
    timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric',
  }).toUpperCase();
  label('✦    ' + date + '    ✦', 1520, 38, mid);
  label('Can you beat my record?', 1664, 44, dark);
  label('sekat.gsphomelab.org', 1732, 35, mid);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(result => result ? resolve(result) : reject(new Error('PNG export failed')), 'image/png'));
  return new File([blob], `quoridor-${key}.png`, { type: 'image/png' });
}
