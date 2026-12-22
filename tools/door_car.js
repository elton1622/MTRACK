'use strict';
/**
 * door_car.js - M Track's own door picture: a dark grey estate seen from the rear left above, drawn here in SVG, and
 * each of its doors open. Bakes apps/markwwd_mtrack/mt_door_art.js.
 *
 *   node tools/door_car.js                  bake (needs playwright, as the emulator does)
 *   node tools/door_car.js --png <dir>      each picture as a PNG too, to look at
 *
 * The drawing's coordinates are 4 per panel pixel (1880 x 1040 for 470 x 260). Seven pictures: `car` (all closed, with
 * its reflection on the floor) and one that lies over it for each open part: FL FR RL RR, tail (tailgate), hood.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const K = 4, W = 470, H = 260;
const OUT = path.join(__dirname, '..', 'apps', 'markwwd_mtrack', 'mt_door_art.js');

const lg = (id, x1, y1, x2, y2, stops) => '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '">'
    + stops.map((s) => '<stop offset="' + s[0] + '" stop-color="' + s[1] + '"' + (s[2] === undefined ? '' : ' stop-opacity="' + s[2] + '"') + '/>').join('') + '</linearGradient>';
const p = (d, fill, more) => '<path d="' + d + '" fill="' + fill + '" ' + (more || '') + '/>';
const s = (d, stroke, w, more) => '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round" ' + (more || '') + '/>';

const DEFS = [
    lg('gHood', 430, 180, 330, 330, [[0, '#8f8c83'], [0.45, '#76736c'], [1, '#5c5a56']]),
    lg('gRoof', 760, 150, 1240, 420, [[0, '#98958b'], [0.45, '#a8a59a'], [1, '#908d84']]),
    lg('gFender', 200, 300, 250, 480, [[0, '#8d8a82'], [0.4, '#6d6b66'], [1, '#2c2b2d']]),
    lg('gFenderLow', 420, 390, 392, 590, [[0, '#6d6b66', 0], [0.12, '#5a5855', 1], [0.36, '#7a7771'], [0.55, '#56544f'], [0.8, '#2d2c2e'], [1, '#232225']]),
    lg('gSide', 800, 440, 752, 690, [[0, '#a19e94'], [0.17, '#938f86'], [0.28, '#5d5b58'], [0.48, '#7e7b75'], [0.62, '#56544f'], [0.8, '#2f2e30'], [1, '#232225']]),
    lg('gRearSide', 1190, 540, 1150, 890, [[0, '#a5a298'], [0.2, '#8e8b83'], [0.27, '#6b6964'], [0.42, '#8a877f'], [0.6, '#54524f'], [0.8, '#343336'], [1, '#1f1e21']]),
    lg('gQuarter', 1230, 400, 1300, 620, [[0, '#a19e94'], [1, '#a9a69b']]),
    lg('gSpoiler', 1300, 380, 1440, 420, [[0, '#a7a499'], [1, '#8f8c84']]),
    lg('gGlass', 800, 250, 900, 520, [[0, '#26262a'], [1, '#111114']]),
    lg('gRear', 1420, 380, 1500, 560, [[0, '#2a2a2f'], [0.6, '#1b1b1f'], [1, '#111114']]),
    lg('gTail', 1500, 540, 1560, 730, [[0, '#6f6b69'], [0.55, '#55524f'], [1, '#403e3e']]),
    lg('gBumper', 1400, 700, 1440, 890, [[0, '#8f8c84'], [0.45, '#7b7872'], [0.7, '#454446'], [1, '#1d1c1f']]),
    lg('gBar', 1380, 600, 1730, 480, [[0, '#a9a69b'], [1, '#8b8880']]),
    lg('gRed', 300, 420, 470, 460, [[0, '#ea2a1f'], [0.45, '#f5453a'], [0.7, '#ef3529'], [1, '#d9231a']]),
    lg('gRedL', 545, 420, 700, 470, [[0, '#ea2a1f'], [0.45, '#f5453a'], [0.7, '#ef3529'], [1, '#d9231a']]),
    lg('gRedFar', 1000, 60, 1080, 220, [[0, '#ef3529'], [1, '#cc211a']]),
    lg('gRedFar2', 1500, 160, 1560, 300, [[0, '#f5453a'], [1, '#d4231a']]),
    lg('gCabin', 520, 250, 620, 620, [[0, '#3a393b'], [0.5, '#1c1b1f'], [1, '#121115']]),
    lg('gFade', 0, 600, 0, 760, [[0, '#fff', 0.5], [1, '#fff', 0]]),
    lg('gFade2', 0, 890, 0, 1035, [[0, '#fff', 0.55], [1, '#fff', 0]]),
    '<filter id="soft3"><feGaussianBlur stdDeviation="3"/></filter>',
    '<filter id="soft8"><feGaussianBlur stdDeviation="8"/></filter>',
    '<filter id="soft16" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="16"/></filter>',
].join('');

// the outline, with everything closed
const ROOFLINE = 'M165 313 C190 284 238 259 300 238 C400 205 520 184 640 181 C680 181 702 184 720 188 C792 160 880 131 1000 127 C1062 126 1132 144 1222 171 C1342 207 1480 250 1545 279 C1576 293 1597 307 1606 323';
const BODY = ROOFLINE + ' C1640 356 1688 412 1716 448 C1728 462 1731 474 1732 495 C1741 512 1741 530 1736 560 C1748 585 1753 622 1750 656 C1749 692 1744 716 1728 742'
    + ' C1650 792 1560 826 1500 845 C1455 862 1395 886 1330 892 L1282 884 C1220 896 1170 892 1130 884 L892 806 L468 624 L300 566 L200 545 C160 480 146 420 148 382 C150 350 160 328 165 313 Z';

/** A wheel about (x, y): b the image of one rim radius to the back, u upwards; in: the way to the wheel's inner side. */
function wheel(x, y, b, u, inn, flip) {
    const m = 'matrix(' + [b[0], b[1], u[0], u[1], x, y].join(' ') + ')';
    let o = '';
    if (!flip) {
        // the tread, seen beside the wheel's face, then the tyre's wall
        o += '<g transform="translate(' + inn[0] + ' ' + inn[1] + ')"><circle r="1.15" transform="' + m + '" fill="#1a1a1c"/></g>';
        for (let i = 1; i < 6; i++) o += '<g transform="translate(' + inn[0] * i / 6 + ' ' + inn[1] * i / 6 + ')"><circle r="1.16" transform="' + m + '" fill="' + (i % 2 ? '#48474a' : '#2b2b2e') + '"/></g>';
        o += '<circle r="1.16" transform="' + m + '" fill="#454447"/><circle r="1.1" transform="' + m + '" fill="#262629"/>';
    }
    o += '<g transform="' + m + '">' + (flip ? '' : '<circle r="1.03" fill="#111114"/><circle r="0.62" fill="#2b2b2f"/><circle r="0.5" fill="#1a1a1d"/>');
    // five double spokes, thicker at the rim, and the rim's edge
    for (let i = 0; i < 5; i++) {
        const a = (i * 72 + 14) * Math.PI / 180, at = (r, d) => (r * Math.cos(a + d)).toFixed(3) + ' ' + (r * Math.sin(a + d)).toFixed(3);
        [-1, 1].forEach((k) => {
            o += '<path d="M' + at(0.12, k * 0.9) + ' L' + at(0.95, k * 0.15) + ' L' + at(0.95, k * 0.31) + ' L' + at(0.2, k * 1.25) + ' Z" fill="#eceae4"/>';
        });
    }
    return o + '<circle r="0.17" fill="#f4f2ec"/><circle r="0.975" fill="none" stroke="#f4f2ec" stroke-width="0.085"/></g>';
}
const FRONT = [250, 490, [58, 23], [-2.3, -92], [30, -8]];
const REAR = [998, 790, [79, 30], [-10, -110], [34, -9]];

/** The car with everything closed. */
function car() {
    let o = '';
    // the floor's reflection: both wheels and the sill's line, fading downwards
    o += '<mask id="mF" maskUnits="userSpaceOnUse" x="0" y="0" width="1880" height="1040"><rect x="150" y="596" width="260" height="170" fill="url(#gFade)"/><rect x="860" y="890" width="280" height="150" fill="url(#gFade2)"/></mask>'
        + '<g mask="url(#mF)">' + wheel(256, 690, [55, 21], [9, 88], [0, 0], true) + wheel(990, 1004, [74, 29], [14, 92], [0, 0], true) + '</g>';
    o += s('M372 692 C520 760 700 840 880 916', '#6d6d72', 7, 'opacity="0.42" filter="url(#soft3)"') + s('M400 730 C540 790 700 862 860 930', '#4c4c52', 18, 'opacity="0.25" filter="url(#soft8)"');
    // body
    o += p(BODY, '#2b2a2c');
    o += p('M165 313 C190 284 238 259 300 238 C400 205 520 184 640 181 C680 181 702 184 720 188 L700 200 C620 232 530 262 462 306 C360 298 260 298 188 303 Z', 'url(#gHood)');
    // the fender, down to the bumper
    o += p('M165 313 L188 303 C260 298 360 298 462 306 L466 334 L470 600 L420 590 L324 520 C330 440 290 362 232 356 C200 354 176 380 170 430 C150 410 146 390 148 382 C150 350 160 328 165 313 Z', 'url(#gFender)');
    o += p('M300 380 C350 384 420 400 470 410 L470 600 L330 560 C332 480 326 420 300 380 Z', 'url(#gFenderLow)');
    o += p('M148 382 C150 362 156 348 166 344 L190 352 C172 372 166 420 176 500 L186 528 C158 470 146 420 148 382 Z', '#4b4a4a');
    o += p('M176 312 L192 306 L201 338 L182 350 Z', '#d9e4ea') + p('M181 318 L190 315 L196 334 L184 341 Z', '#8fa6b4');
    o += s('M190 303 C262 299 360 299 458 306', '#3b3a3a', 3);
    // the side: front door, rear door
    o += p('M462 306 L470 336 C560 366 640 394 722 420 C820 446 930 474 1030 498 L1012 512 C960 562 905 620 878 700 L862 768 L468 612 Z', 'url(#gSide)');
    o += p('M470 336 C560 366 640 394 722 420 C820 446 930 474 1030 498 L1024 516 C920 492 810 462 716 436 C640 414 550 384 470 354 Z', '#aaa79c');
    o += s('M474 424 C560 446 640 468 704 486 C800 512 920 540 1030 566 C1100 584 1160 600 1214 612', '#454441', 13, 'opacity="0.55" filter="url(#soft3)"');
    o += p('M474 596 C560 604 640 640 700 652 C760 664 820 668 868 668 L856 742 L470 604 Z', '#1f1e21', 'opacity="0.75" filter="url(#soft3)"');
    o += p('M480 572 C560 588 620 616 672 634 C740 654 810 662 864 660 L862 668 C800 672 736 666 668 648 C600 628 540 600 480 584 Z', '#74716b', 'opacity="0.7" filter="url(#soft3)"');
    // the quarter panel and the bumper's side
    o += p('M1030 498 C1090 512 1150 520 1216 522 L1240 384 L1276 428 C1300 480 1330 530 1366 578 L1382 606 L1376 640 L1300 646 L1262 612 L1230 612 L1262 690 L1310 700 L1400 716 L1402 790 L1330 892 L1282 884 C1220 896 1170 892 1130 884 L1112 860 C1110 780 1072 690 1010 660 C970 645 926 652 902 690 C920 620 960 566 1012 512 Z', 'url(#gRearSide)');
    o += p('M1030 498 C1090 512 1150 520 1216 522 C1236 520 1240 510 1234 490 C1222 448 1200 420 1168 402 L1240 384 L1276 428 C1300 480 1330 530 1366 578 L1382 606 L1262 612 L1228 612 C1160 598 1090 578 1026 562 L980 552 Z', 'url(#gQuarter)');
    o += s('M1026 564 C1100 582 1160 598 1222 611', '#5d5b57', 9, 'opacity="0.8" filter="url(#soft3)"');
    o += p('M1240 690 C1270 700 1300 706 1330 708 L1330 892 L1282 884 L1230 880 C1262 830 1268 760 1240 690 Z', '#3a393b', 'opacity="0.6" filter="url(#soft16)"') + s('M1150 852 C1190 856 1228 848 1244 820', '#77746e', 4, 'opacity="0.5" filter="url(#soft3)"');
    // roof, its rear edge and spoiler, the fin
    o += p('M560 262 C620 232 670 208 720 188 C792 160 880 131 1000 127 C1062 126 1132 144 1222 171 C1342 207 1480 250 1545 279 L1242 385 C1180 350 1110 320 1040 300 C930 268 810 240 740 230 C670 224 610 238 560 262 Z', 'url(#gRoof)');
    o += p('M600 238 C660 216 700 212 760 218 C860 236 1000 280 1100 318 C1160 340 1206 362 1236 380 L1204 378 C1140 346 1050 312 960 288 C860 262 780 242 720 236 C680 232 640 236 600 248 Z', '#6b6963', 'opacity="0.85"');
    o += p('M900 268 C960 286 1010 304 1060 324 C1130 350 1190 384 1216 440 L1232 500 L1290 440 L1244 383 C1180 350 1110 322 1040 300 C990 286 940 276 900 262 Z', '#a19e94');
    o += p('M1242 385 L1545 279 C1576 293 1597 307 1606 323 L1590 328 L1276 430 Z', 'url(#gSpoiler)');
    o += s('M1242 385 C1340 346 1450 308 1545 279', '#4c4a47', 4);
    o += p('M1262 264 C1276 254 1300 258 1326 286 C1312 290 1282 288 1262 264 Z', '#c9c6bb') + p('M1274 270 C1290 264 1306 272 1318 285 C1300 286 1286 282 1274 270 Z', '#7a7871');
    // the light along the outline
    o += s('M168 311 C194 284 240 260 302 239 C402 206 522 186 640 183 C680 183 702 186 720 190 C794 162 882 133 1000 130 C1062 129 1130 147 1220 173 C1340 209 1478 252 1543 281 C1572 295 1592 308 1600 322', '#e4e1d7', 8);
    o += s('M1600 322 C1636 356 1684 412 1714 450', '#b5b2a8', 6);
    // the bonnet's rear edge, wipers' gap, the front pillar with the bright trim over the doors
    o += p('M462 306 C530 262 620 232 706 197 L716 192 C660 222 600 246 556 268 L470 322 Z', '#18171a');
    o += s('M470 330 C520 296 566 270 612 252 C660 234 720 232 790 246 C880 266 980 298 1060 330 C1120 354 1170 384 1198 420 C1216 446 1226 480 1230 512', '#c4c1b6', 12);
    // glass and pillars
    o += p('M478 338 C526 304 570 278 616 260 C662 242 720 240 788 254 C880 274 976 306 1056 338 C1112 360 1158 386 1184 420 C1202 446 1212 480 1218 514 C1150 514 1090 506 1032 494 C930 470 820 442 722 414 C640 392 556 364 478 338 Z', 'url(#gGlass)');
    // seats seen through the glass: soft shapes
    o += p('M560 352 C566 316 590 298 618 304 C642 312 640 352 628 384 L560 362 Z', '#45444a', 'opacity="0.75" filter="url(#soft3)"');
    o += p('M822 312 C832 296 878 300 906 322 C916 346 908 366 890 378 C862 384 832 382 826 372 Z', '#565558', 'opacity="0.8" filter="url(#soft3)"') + p('M790 418 C800 392 850 380 900 374 C918 380 924 410 918 446 Z', '#4a494c', 'opacity="0.8" filter="url(#soft3)"');
    o += p('M1062 400 C1084 392 1130 400 1160 420 L1186 470 L1062 484 Z', '#3b3a3e', 'opacity="0.8" filter="url(#soft3)"');
    o += p('M786 254 L818 262 L752 422 L720 414 Z', '#2a2a2d') + s('M818 264 L754 420', '#8d8a82', 5);
    o += p('M966 303 L986 310 L938 464 L918 459 Z', '#908d85') + p('M1008 320 L1040 332 L1034 494 L1012 489 Z', '#9b988e') + s('M1012 324 L1016 488', '#45443f', 3);
    o += s('M470 338 C560 366 640 394 722 418 C820 446 930 474 1032 498 C1092 512 1150 520 1220 520', '#d3d0c5', 7);
    // the mirror
    o += p('M398 318 C414 306 442 308 456 322 L464 344 L452 366 L412 364 C396 354 392 332 398 318 Z', '#8c8981') + p('M400 330 C414 340 436 346 460 346 L452 366 L412 364 C400 356 396 342 400 330 Z', '#3c3b3d');
    // door seams, handles
    o += s('M468 340 L470 604', '#242326', 5) + s('M720 420 C700 460 684 500 674 556 L668 660', '#242326', 5) + s('M1026 500 L1014 512 C964 562 920 612 896 660', '#33322f', 4);
    [[652, 466], [916, 531]].forEach((h) => {
        o += '<g transform="translate(' + h[0] + ' ' + h[1] + ') rotate(15)"><ellipse rx="37" ry="17" fill="#3d3c3b"/><ellipse cx="0" cy="2" rx="35" ry="8" fill="#cfccc2"/><ellipse cx="0" cy="9" rx="30" ry="5" fill="#6f6c66"/></g>';
    });
    // the sill
    o += p('M440 600 L470 604 L862 742 L892 790 L892 806 L862 778 L440 622 Z', '#1d1c1f') + s('M446 612 C580 660 720 712 862 766', '#bdbab0', 8) + s('M476 594 C600 638 740 690 858 734', '#5f5d59', 4);
    // the arches and wheels
    o += p('M176 500 C166 430 178 362 232 358 C292 362 332 440 324 524 L300 566 L200 545 Z', '#0d0d10') + s('M176 470 C172 410 190 360 234 358 C292 364 330 440 324 522', '#5b5955', 6);
    o += p('M890 800 C884 720 912 654 976 652 C1060 654 1112 760 1112 868 L1130 884 L1040 912 L900 830 Z', '#0d0d10') + s('M890 760 C890 700 920 650 978 650 C1052 654 1106 740 1114 852', '#6b6963', 7);
    o += '<clipPath id="cF"><path d="M184 540 C168 440 182 364 234 362 C290 368 326 440 321 530 L330 640 L180 640 Z"/></clipPath><clipPath id="cR"><path d="M896 790 C892 716 918 658 976 657 C1050 660 1100 740 1108 860 L1120 1000 L860 1000 Z"/></clipPath>'
        + '<g clip-path="url(#cF)">' + wheel.apply(null, FRONT) + '</g><g clip-path="url(#cR)">' + wheel.apply(null, REAR) + '</g>';
    // the rear window
    o += p('M1270 432 L1276 428 L1590 328 L1604 322 C1640 356 1688 412 1712 446 C1650 500 1500 556 1366 578 C1330 530 1300 480 1270 432 Z', '#59575a');
    o += p('M1300 430 L1584 336 C1624 372 1668 420 1690 446 C1640 486 1500 536 1386 556 C1350 514 1322 470 1300 430 Z', 'url(#gRear)');
    o += p('M1330 440 L1560 364 L1600 410 L1370 486 Z', '#333338', 'opacity="0.55" filter="url(#soft8)"');
    o += p('M1510 520 C1524 492 1550 478 1590 470 C1616 470 1636 478 1652 470 L1640 482 C1600 502 1550 518 1510 528 Z', '#4b4a4d');
    o += s('M1416 387 C1450 377 1484 366 1512 356', '#c81e18', 6);
    // tailgate: bright bar, dark band, panel, recess
    o += p('M1366 578 C1500 556 1650 500 1712 446 L1728 462 L1730 484 C1660 540 1520 588 1382 606 Z', 'url(#gBar)');
    o += p('M1376 604 C1520 588 1660 540 1731 482 L1738 520 C1700 566 1560 618 1472 634 L1376 640 Z', '#1d1c20');
    o += p('M1378 636 L1472 632 C1560 616 1690 570 1737 520 L1736 560 C1744 580 1746 600 1712 616 C1640 656 1500 712 1404 730 L1392 700 Z', 'url(#gTail)');
    o += p('M1408 728 C1500 710 1640 656 1716 604 L1706 640 C1650 690 1540 742 1452 768 Z', '#161519');
    // bumper: its bright lip, reflectors, the dark part and the tail pipes
    o += p('M1262 690 C1290 706 1340 712 1396 706 L1408 730 L1452 768 C1540 742 1650 690 1706 640 L1720 596 L1744 584 C1752 620 1752 640 1750 656 C1749 692 1744 716 1728 742 C1650 792 1560 826 1500 845 C1455 862 1395 886 1330 892 L1282 884 C1300 850 1300 760 1262 690 Z', 'url(#gBumper)');
    o += s('M1316 752 C1360 784 1410 792 1462 786 C1560 762 1680 706 1744 660', '#c9c6bb', 9) + p('M1452 768 C1540 742 1650 690 1706 640 L1712 662 C1650 712 1540 764 1462 784 Z', '#8f8c84');
    o += p('M1312 822 C1380 812 1440 806 1500 790 C1600 760 1690 720 1746 680 L1740 716 L1728 742 C1650 792 1560 826 1500 845 C1440 858 1400 872 1370 884 L1310 846 Z', '#1a1a1d');
    o += p('M1312 826 C1370 818 1420 814 1466 802 C1430 838 1390 862 1354 886 L1290 878 C1306 862 1312 846 1312 826 Z', '#6e6b67', 'opacity="0.75"') + s('M1284 874 C1300 884 1326 890 1346 888', '#d8d5ca', 9) + s('M1510 838 C1580 814 1650 782 1706 748', '#8f8c85', 9);
    o += '<ellipse cx="1418" cy="884" rx="24" ry="17" transform="rotate(-32 1418 884)" fill="#c9c7bf"/><ellipse cx="1422" cy="888" rx="15" ry="9" transform="rotate(-32 1422 888)" fill="#2a2a2c"/>'
        + '<ellipse cx="1718" cy="742" rx="17" ry="8" transform="rotate(-52 1718 742)" fill="#bcbab2"/>';
    o += p('M1312 746 C1350 740 1380 736 1404 732 L1410 744 C1380 752 1340 756 1318 754 Z', '#b3202b') + p('M1716 598 L1736 572 L1738 590 L1716 612 Z', '#b3202b');
    // tail lights
    o += p('M1226 612 L1262 610 C1282 620 1294 640 1312 644 C1370 642 1420 636 1472 628 L1474 654 C1420 676 1370 694 1314 694 C1284 692 1264 684 1252 662 Z', '#7a0f14');
    o += p('M1306 650 C1370 648 1420 642 1466 634 L1466 646 C1420 658 1370 664 1322 664 Z', '#c0222a');
    o += p('M1240 616 L1260 616 C1280 630 1292 660 1318 668 C1370 668 1420 656 1470 646 L1470 656 C1420 674 1370 688 1316 686 C1286 684 1268 674 1256 650 Z', '#ff5a2a') + s('M1252 624 C1268 650 1284 676 1318 677 C1370 678 1420 664 1464 652', '#ffb070', 7);
    o += p('M1714 508 L1728 500 L1740 512 C1738 534 1720 548 1700 562 L1672 572 L1666 556 C1694 542 1708 528 1714 508 Z', '#c0222a') + s('M1728 510 C1722 534 1704 548 1678 562', '#ff6a3a', 11);
    // a plain round badge spot is left out: the car carries no maker's mark
    return o;
}

/** A part standing open: red, its edge bright, a soft red light about it; shade: a darker inner panel, light: soft light on it. */
function open(d, grad, shade, light) {
    return p(d, '#ff2414', 'opacity="0.65" filter="url(#soft16)"') + p(d, grad) + (shade ? p(shade, '#c51a13', 'opacity="0.55" filter="url(#soft3)"') : '')
        + (light ? s(light, '#ff8d7d', 14, 'opacity="0.55" filter="url(#soft8)"') : '')
        + s(d, '#ff7a1a', 13) + s(d, '#ffd23c', 6.5);
}
/** Only what lies outside the closed car: for the doors of the far side. */
const behind = (o) => '<mask id="mB" maskUnits="userSpaceOnUse" x="0" y="0" width="1880" height="1040"><rect width="1880" height="1040" fill="#fff"/>' + p(BODY, '#000') + s(ROOFLINE, '#000', 5) + '</mask><g mask="url(#mB)">' + o + '</g>';

const PARTS = {
    FL: () => {
        // the opening: cabin, dashboard, steering wheel, the seat's foot; then the door itself
        let o = p('M474 338 C526 302 570 276 616 258 C662 242 720 240 790 254 L724 416 C704 456 686 500 676 556 L670 660 L474 594 Z', 'url(#gCabin)');
        o += p('M484 360 C520 330 566 312 620 306 C660 304 690 316 700 340 L640 420 C590 436 530 446 494 452 Z', '#59575a') + p('M494 376 C530 350 570 334 612 332 L604 400 C570 414 530 424 498 430 Z', '#454447') + p('M540 352 L578 344 L584 368 L552 378 Z', '#17161a');
        o += p('M620 270 C670 250 730 250 772 262 L752 306 C716 292 664 292 628 306 Z', '#4a494c', 'opacity="0.9"');
        o += '<g transform="translate(676 358) rotate(-14)"><ellipse rx="47" ry="66" fill="none" stroke="#8f8c86" stroke-width="13"/><ellipse rx="17" ry="24" fill="#6f6d69"/><path d="M-42 -4 L42 -4 M0 4 L0 60" stroke="#6f6d69" stroke-width="11"/></g>';
        o += p('M640 520 C660 496 676 492 694 494 L674 560 L670 612 L628 588 C626 560 630 540 640 520 Z', '#6a6764') + p('M500 452 C560 446 620 430 668 440 L640 520 C600 560 560 580 510 566 Z', '#151419');
        o += p('M476 566 L668 634 L668 662 L474 596 Z', '#4b4a4b') + s('M482 572 L664 636', '#a9a69c', 5) + s('M474 338 L474 594', '#6f6d69', 5);
        o += open('M456 302 C446 288 436 278 424 278 C410 284 402 296 388 312 C360 314 334 314 314 320 C300 332 298 352 310 368 C326 376 342 376 354 378 C344 404 336 430 326 450 C312 466 300 474 296 494 C288 550 290 620 298 690 C302 708 308 720 317 726 C338 706 354 672 376 652 C400 646 420 624 440 602 C454 584 466 570 470 556 C472 536 468 520 462 506 C458 440 458 370 456 302 Z',
            'url(#gRed)', 'M372 420 C360 480 362 560 372 636 C340 660 330 690 318 706 C304 660 300 560 304 500 C330 470 352 450 372 420 Z', 'M420 330 C392 400 386 500 392 600');
        return o;
    },
    RL: () => {
        let o = p('M808 270 C880 286 970 316 1010 330 L1014 488 L1010 508 C960 560 912 618 890 678 L858 734 L672 660 C672 600 682 540 700 480 L738 420 Z', 'url(#gCabin)');
        o += p('M836 320 C846 300 890 304 916 326 C926 352 918 372 900 384 C872 390 842 388 838 378 Z', '#6b696a') + p('M804 470 C812 410 856 388 904 384 C940 396 960 470 948 540 L812 520 Z', '#59575a') + p('M740 560 C760 520 840 520 944 540 C930 590 900 640 884 672 L730 626 Z', '#6b6967') + p('M740 560 C760 520 840 520 944 540 L930 568 C860 552 790 554 736 580 Z', '#8a8781');
        o += p('M676 636 L862 704 L858 738 L672 664 Z', '#4b4a4b') + s('M684 640 L856 702', '#a9a69c', 5);
        o += p('M786 254 L822 263 L756 424 C728 470 706 520 700 566 L698 672 L670 662 L674 556 C684 500 700 460 720 416 Z', '#3a393b') + s('M822 264 L756 424', '#8d8a82', 5);
        o += open('M704 676 C702 600 704 540 700 482 C696 420 694 350 684 290 C672 290 650 310 624 332 C596 354 570 376 558 398 C548 440 540 486 537 528 C540 560 556 584 566 612 C578 650 590 710 602 742 C608 754 614 758 622 752 C648 728 680 702 704 676 Z',
            'url(#gRedL)', 'M632 420 C612 490 610 580 628 690 C614 730 606 720 596 690 C580 630 552 570 548 524 C552 470 580 440 632 420 Z', 'M668 340 C648 430 650 540 664 650');
        return o;
    },
    FR: () => behind(open('M963 440 C958 380 958 300 966 226 C968 208 972 198 980 190 C1030 148 1100 96 1168 54 C1204 40 1250 30 1284 28 C1296 30 1300 36 1298 46 C1296 100 1292 140 1284 176 C1276 230 1250 300 1242 404 Z', 'url(#gRedFar)', '', 'M1030 150 C1100 100 1180 66 1270 52')),
    RR: () => behind(open('M1202 512 C1204 440 1206 370 1216 322 C1230 250 1238 190 1256 132 C1262 122 1272 118 1286 117 C1370 114 1460 114 1528 116 C1540 118 1544 126 1548 138 L1578 206 C1580 216 1578 224 1572 232 L1552 262 L1404 496 Z', 'url(#gRedFar)', '', 'M1284 140 C1370 134 1450 134 1524 138')),
    tail: () => {
        let o = p('M1276 430 L1590 328 L1604 322 C1640 356 1688 412 1716 448 L1736 520 L1712 616 C1640 656 1500 712 1404 730 L1376 640 L1366 578 C1330 530 1300 480 1276 430 Z', '#151419');
        o += p('M1392 690 C1500 664 1620 612 1706 556 L1712 616 C1640 656 1500 712 1404 730 Z', '#59575a') + p('M1310 446 L1588 354 L1690 470 L1690 540 C1600 600 1480 640 1396 660 L1386 590 Z', '#2b2a2e') + s('M1276 430 C1300 480 1330 530 1366 578 L1376 640 L1404 730', '#8b8880', 8);
        // the lights' halves that stay on the body
        o += p('M1226 612 L1262 610 C1282 620 1294 640 1312 644 L1376 641 L1382 682 C1360 688 1336 694 1314 694 C1284 692 1264 684 1252 662 Z', '#7a0f14') + s('M1252 624 C1268 650 1284 676 1318 677 L1374 674', '#ff7a45', 12);
        return o + open('M1284 372 L1600 271 C1626 246 1654 214 1680 188 L1742 120 C1756 110 1772 106 1784 100 L1812 74 C1816 66 1810 62 1800 64 L1496 154 C1480 160 1470 166 1460 176 L1416 212 C1396 222 1380 226 1366 234 C1348 258 1320 310 1284 372 Z', 'url(#gRedFar2)', 'M1400 246 L1690 156 L1600 246 L1340 326 Z', 'M1490 176 L1770 92');
    },
    hood: () => {
        let o = p('M165 313 C190 284 238 259 300 238 C400 205 520 184 640 181 L720 188 L462 306 C360 298 260 298 188 303 Z', '#17161a') + p('M230 292 C330 250 470 214 600 206 L640 214 L470 292 C380 286 300 286 230 292 Z', '#343336') + p('M330 262 L470 222 L520 236 L390 280 Z', '#4b4a4d');
        return o + open('M486 317 L690 249 L876 208 L733 113 C690 84 650 66 604 56 C570 50 540 50 507 54 C460 60 420 70 386 79 C346 90 312 100 282 111 C262 120 254 132 253 146 C276 172 306 196 337 217 Z', 'url(#gRedFar)', 'M480 292 L680 230 L820 200 L710 128 C640 90 560 82 500 88 C420 100 340 122 300 142 C330 172 390 226 480 292 Z', 'M320 128 C420 90 540 74 640 90');
    },
};
const NAMES = ['car', 'FR', 'RR', 'hood', 'FL', 'RL', 'tail'];     // in the order they lie over each other
const svg = (name) => '<svg xmlns="http://www.w3.org/2000/svg" width="' + W * K + '" height="' + H * K + '" viewBox="0 0 ' + W * K + ' ' + H * K + '"><defs>' + DEFS + '</defs>' + (name === 'car' ? car() : PARTS[name]()) + '</svg>';

/** Each picture as straight RGBA at panel size (every pixel the mean of its 4 x 4), in Chromium. */
async function pixels() {
    const { chromium } = require('playwright');
    const b = await chromium.launch(), out = {};
    try {
        const page = await b.newPage();
        for (const n of NAMES) {
            const b64 = await page.evaluate(async ({ src, w, h, k }) => {
                const img = new Image();
                img.src = 'data:image/svg+xml;base64,' + src;
                await img.decode();
                const c = document.createElement('canvas'); c.width = w * k; c.height = h * k;
                const g = c.getContext('2d'); g.drawImage(img, 0, 0);
                const d = g.getImageData(0, 0, w * k, h * k).data, o = new Uint8Array(w * h * 4);
                for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                    let r = 0, gg = 0, bb = 0, a = 0;
                    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) { const q = ((y * k + j) * w * k + x * k + i) * 4, al = d[q + 3]; r += d[q] * al; gg += d[q + 1] * al; bb += d[q + 2] * al; a += al; }
                    const q = (y * w + x) * 4;
                    if (a) { o[q] = r / a + 0.5; o[q + 1] = gg / a + 0.5; o[q + 2] = bb / a + 0.5; o[q + 3] = a / (k * k) + 0.5; }
                }
                let t = ''; for (let i = 0; i < o.length; i += 8192) t += String.fromCharCode.apply(null, o.subarray(i, i + 8192));
                return btoa(t);
            }, { src: Buffer.from(svg(n)).toString('base64'), w: W, h: H, k: K });
            out[n] = Buffer.from(b64, 'base64');
        }
    } finally { await b.close(); }
    return out;
}

/** A PNG file of straight RGBA pixels. */
function png(px, w, h) {
    const table = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** A picture's own box, its four channels one after the other, each byte less the one above it, deflated. */
function pack(px) {
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 1) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, raw = Buffer.alloc(w * h * 4);
    for (let c = 0, i = 0; c < 4; c++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        const at = (yy) => { const q = ((y0 + yy) * W + x0 + x) * 4; return px[q + 3] > 1 ? px[q + c] : 0; };
        raw[i] = (at(y) - (y ? at(y - 1) : 0)) & 255;
    }
    return { x: x0, y: y0, w, h, data: zlib.deflateSync(raw, { level: 9 }).toString('base64') };
}

async function main() {
    const px = await pixels(), i = process.argv.indexOf('--png');
    if (i > 0) {
        const dir = process.argv[i + 1];
        NAMES.forEach((n) => fs.writeFileSync(path.join(dir, 'door_' + n + '.png'), png(px[n], W, H)));
        NAMES.forEach((n) => fs.writeFileSync(path.join(dir, 'door_' + n + '.svg'), svg(n)));
    }
    const parts = NAMES.map((n) => '    ' + n + ': ' + JSON.stringify(pack(px[n])).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w)/g, ', ').replace(/"/g, "'"));
    const text = "'use strict';\n/* M Track's own door picture, made by tools/door_car.js: do not edit. The car, then what lies over it for each open\n * part, in their order; each its box in the " + W + ' x ' + H + ' picture and its pixels (mt_door.js reads them). */\n'
        + 'module.exports = {\n    w: ' + W + ', h: ' + H + ",\n    order: ['" + NAMES.join("', '") + "'],\n" + parts.join(',\n') + ',\n};\n';
    fs.writeFileSync(OUT, text);
    console.log(path.relative(process.cwd(), OUT) + ': ' + Math.round(text.length / 1024) + ' KB');
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { svg, NAMES };
