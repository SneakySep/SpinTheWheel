"use strict";

/*
 * Shared wheel artwork for the guest wheel and the host stage screen.
 * The wheel deliberately contains no guest names — only numbers and motifs.
 */
function polar(cx, cy, radius, degrees) {
  const radians = (degrees * Math.PI) / 180;
  return {
    x: cx + Math.cos(radians) * radius,
    y: cy + Math.sin(radians) * radius,
  };
}

function wheelMarkup(count) {
  const hasNumbers = count >= 1;
  const segments = hasNumbers ? count : 10;
  const step = 360 / segments;
  const radius = 430;
  const numberRadius = 318;
  const sliceParts = [];
  const numberParts = [];
  const decorationParts = [];

  for (let index = 0; index < segments; index += 1) {
    const start = -90 + index * step;
    const end = start + step;
    const fill = index % 2 === 1 ? "#b32b31" : "#f3e7cf";

    if (segments === 1) {
      sliceParts.push(
        `<circle cx="500" cy="500" r="${radius}" fill="${fill}" stroke="#a4762d" stroke-width="1.25" stroke-opacity=".72"/>`
      );
    } else {
      const largeArc = step > 180 ? 1 : 0;
      const startPoint = polar(500, 500, radius, start);
      const endPoint = polar(500, 500, radius, end);
      sliceParts.push(
        `<path d="M500 500 L${startPoint.x.toFixed(2)} ${startPoint.y.toFixed(2)} A${radius} ${radius} 0 ${largeArc} 1 ${endPoint.x.toFixed(2)} ${endPoint.y.toFixed(2)} Z" fill="${fill}" stroke="#a4762d" stroke-width="1.25" stroke-opacity=".72"/>`
      );
    }

    const angle = start + step / 2;
    const point = polar(500, 500, numberRadius, angle);
    const arcRoom = (Math.PI * 2 * numberRadius) / segments;
    const badgeRadius = Math.max(15, Math.min(44, arcRoom * 0.31));
    const fontSize = Math.max(13, badgeRadius * 1.02);

    if (hasNumbers) {
      const badgeFill = index % 2 === 1 ? "#f3e7cf" : "#b32b31";
      const textFill = index % 2 === 1 ? "#8a2027" : "#f8efdd";
      const sparkleRadius = Math.max(12, numberRadius - badgeRadius * 2.4);

      if (segments <= 20) {
        const sparkle = polar(500, 500, sparkleRadius, angle);
        decorationParts.push(
          `<circle cx="${sparkle.x.toFixed(2)}" cy="${sparkle.y.toFixed(2)}" r="${Math.max(1.6, badgeRadius * 0.09).toFixed(2)}" fill="#d7a64e" opacity=".7"/>`
        );
      }

      numberParts.push(`
        <g transform="rotate(${(angle + 90).toFixed(3)} ${point.x.toFixed(2)} ${point.y.toFixed(2)})">
          <circle cx="${point.x.toFixed(2)}" cy="${point.y.toFixed(2)}" r="${badgeRadius.toFixed(2)}" fill="${badgeFill}" stroke="#d7a64e" stroke-width="${Math.max(1.2, badgeRadius * 0.06).toFixed(2)}"/>
          <text x="${point.x.toFixed(2)}" y="${point.y.toFixed(2)}" fill="${textFill}" font-family="Work Sans, Segoe UI, sans-serif" font-size="${fontSize.toFixed(2)}" font-weight="600" text-anchor="middle" dominant-baseline="central" letter-spacing="-.04em">${index + 1}</text>
        </g>
      `);
    } else {
      const decor = polar(500, 500, 322, angle);
      decorationParts.push(`
        <g transform="rotate(${(angle + 90).toFixed(2)} ${decor.x.toFixed(2)} ${decor.y.toFixed(2)})" opacity=".55">
          <path d="M${decor.x.toFixed(2)} ${(decor.y - 13).toFixed(2)} C${(decor.x + 3).toFixed(2)} ${(decor.y - 4).toFixed(2)} ${(decor.x + 8).toFixed(2)} ${(decor.y - 3).toFixed(2)} ${(decor.x + 16).toFixed(2)} ${decor.y.toFixed(2)} C${(decor.x + 8).toFixed(2)} ${(decor.y + 3).toFixed(2)} ${(decor.x + 3).toFixed(2)} ${(decor.y + 4).toFixed(2)} ${decor.x.toFixed(2)} ${(decor.y + 13).toFixed(2)} C${(decor.x - 3).toFixed(2)} ${(decor.y + 4).toFixed(2)} ${(decor.x - 8).toFixed(2)} ${(decor.y + 3).toFixed(2)} ${(decor.x - 16).toFixed(2)} ${decor.y.toFixed(2)} C${(decor.x - 8).toFixed(2)} ${(decor.y - 3).toFixed(2)} ${(decor.x - 3).toFixed(2)} ${(decor.y - 4).toFixed(2)} ${decor.x.toFixed(2)} ${(decor.y - 13).toFixed(2)} Z" fill="#b48635"/>
        </g>
      `);
    }
  }

  const stripeCircumference = 2 * Math.PI * 451;
  const stripeLength = stripeCircumference / (segments * 2);

  return `
    <defs>
      <radialGradient id="wheelShade" cx="50%" cy="46%" r="55%">
        <stop offset="48%" stop-color="#0a1710" stop-opacity="0"/>
        <stop offset="82%" stop-color="#0a1710" stop-opacity=".1"/>
        <stop offset="100%" stop-color="#0a1710" stop-opacity=".28"/>
      </radialGradient>
      <radialGradient id="wheelEdge" cx="50%" cy="50%" r="50%">
        <stop offset="94%" stop-color="#0a2119" stop-opacity="0"/>
        <stop offset="100%" stop-color="#071a13" stop-opacity=".7"/>
      </radialGradient>
    </defs>
    <circle cx="500" cy="500" r="500" fill="#0a2119"/>
    <circle cx="500" cy="500" r="496" fill="#f3e7cf"/>
    ${sliceParts.join("")}
    <circle cx="500" cy="500" r="${radius}" fill="url(#wheelShade)" pointer-events="none"/>
    <circle cx="500" cy="500" r="451" fill="none" stroke="#f3e7cf" stroke-width="40"/>
    <circle cx="500" cy="500" r="451" fill="none" stroke="#b32b31" stroke-width="40" stroke-dasharray="${(stripeLength - 0.4).toFixed(2)} ${(stripeLength + 0.4).toFixed(2)}" transform="rotate(-90 500 500)"/>
    <circle cx="500" cy="500" r="430" fill="none" stroke="#d7a64e" stroke-width="2.4"/>
    <circle cx="500" cy="500" r="471" fill="none" stroke="#d7a64e" stroke-width="2.4"/>
    <circle cx="500" cy="500" r="474" fill="none" stroke="#8b6327" stroke-width="1" opacity=".7"/>
    <circle cx="500" cy="500" r="143" fill="none" stroke="#d7a64e" stroke-width="2" stroke-dasharray="3 9" opacity=".56"/>
    <circle cx="500" cy="500" r="500" fill="url(#wheelEdge)" pointer-events="none"/>
    ${decorationParts.join("")}
    ${numberParts.join("")}
  `;
}

function buildLights(container, count = 24) {
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < count; index += 1) {
    const bulb = document.createElement("span");
    bulb.className = "bulb";
    bulb.style.setProperty("--angle", `${(360 / count) * index}deg`);
    bulb.style.setProperty("--delay", `${(-Math.random() * 4).toFixed(2)}s`);
    fragment.append(bulb);
  }
  container.replaceChildren(fragment);
}
