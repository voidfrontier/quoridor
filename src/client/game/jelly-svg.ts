import { gojo } from './sorcerers';
import { attachments, expressionArt, outline, rest, shadowScale, type JellyPose } from './jelly';
import { bodyArt, shapesSvg } from './looks';
import { layers } from './rig';

// Keep the original accessory nodes and animation classes throughout a sample.
export function jellySvg(svg: SVGSVGElement, color: string, hat: string) {
  const slots = Object.fromEntries(
    layers.map((name) => [name, svg.querySelector<SVGGElement>('[data-slot="' + name + '"]')!]),
  );
  const base = bodyArt(color).base!;
  const original = slots.face.innerHTML;
  const body = svg.querySelector('[data-body]')!;
  const shadow = svg.querySelector('ellipse')!;
  let previous = rest;
  return (pose: JellyPose, lift: number) => {
    body.setAttribute('transform', 'translate(0 ' + -lift + ')');
    shadow.setAttribute('rx', String(26 * shadowScale(lift, pose)));
    shadow.setAttribute('ry', String(7 * shadowScale(lift, pose)));
    if (pose === rest && previous === rest) return;
    const shapes = outline(base, pose);
    if (shapes[0].k === 'poly' && slots.base.firstElementChild?.localName === 'polygon') {
      shapes.forEach((shape, i) => {
        if (shape.k === 'poly') slots.base.children[i].setAttribute('points', shape.p.join(' '));
      });
    } else slots.base.innerHTML = shapesSvg(shapes, color);
    for (const [key, { x, y, sx, sy }] of Object.entries(attachments(pose, hat))) {
      slots[key].setAttribute('transform', `translate(${x} ${y}) scale(${sx} ${sy})`);
    }
    if (pose.expression !== previous.expression) {
      if (svg.hasAttribute('data-custom-eyes')) slots.faceAccessory.style.visibility = pose.expression === 'normal' ? '' : 'hidden';
      slots.face.innerHTML =
        pose.expression === 'normal' ? original : shapesSvg([...expressionArt(pose.expression), ...(svg.hasAttribute('data-blindfold') ? gojo.eyes : [])], color);
    }
    previous = pose;
  };
}
