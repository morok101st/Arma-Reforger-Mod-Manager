import { useId } from "react";

export function BrandLogo({ className, label }: { className?: string; label?: string }) {
  const id = useId();
  const tile = '#' + id + '-tile';
  const shield = 'url(#' + id + '-shield)';
  const foreground = 'url(#' + id + '-foreground)';
  const gold = 'url(#' + id + '-gold)';

  return (
    <svg
      className={className ? `brand-logo ${className}` : "brand-logo"}
      viewBox="0 0 640 640"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <path id={id + "-tile"} d="M92 271 239 181Q251 173 263 181L416 270Q431 280 416 294L265 382Q255 389 243 382L94 296Q78 285 92 271Z" />
        <path id={id + "-gear"} d="M470 77Q451 76 449 103L443 114 431 118 415 107Q404 99 393 111L376 129Q367 138 376 151L385 162 380 175 356 181Q344 183 346 197L346 225Q347 238 362 242L379 247 384 259 374 274Q366 286 377 297L397 316Q406 325 419 316L434 306 446 312 452 334Q454 346 467 347L491 348Q505 348 507 333L513 318 527 311 547 323Q558 330 567 320L585 303Q595 293 587 281L577 264 583 254 601 251Q617 247 615 233L615 210Q615 198 601 195L585 192 578 178 591 162Q600 151 590 140L577 122Q570 113 558 119L540 127 519 117 514 94Q512 81 499 80Z" />
        <clipPath id={id + "-shield"}>
          <path d="M332 388L474 335 600 376Q615 381 614 399V469Q615 568 475 636Q335 577 332 479Z" />
        </clipPath>
        <mask id={id + "-foreground"} className="brand-logo-mask">
          <g fill="white">
            <use href={tile} y={126} />
            <use href={tile} y={63} />
            <use href={tile} />
            <use href={'#' + id + '-gear'} />
          </g>
          <image href="/icon-ui.png" width={640} height={640} clipPath={shield} />
        </mask>
        <linearGradient id={id + "-gold"} x1="0" x2="1" y1="0" y2=".25">
          <stop stopColor="#ffe385" stopOpacity={0} />
          <stop offset=".5" stopColor="#fff3ba" />
          <stop offset="1" stopColor="#ffe385" stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d="M451 56A294 294 0 1 0 411 583M619 280A294 294 0 0 1 610 379" fill="none" stroke="#ffd52b" strokeWidth={24} />
      <g className="brand-logo-gear">
        <use href={'#' + id + '-gear'} fill="white" stroke="#292827" strokeWidth={12} />
        <circle cx={482} cy={212} r={52} fill="#292827" stroke="#101011" strokeWidth={2} />
      </g>
      <g className="brand-logo-stack" stroke="#292827" strokeWidth={12} strokeLinejoin="round">
        {[126, 63, 0].map(y => (
          <g key={y} transform={`translate(0 ${y})`}>
            <use className="brand-logo-tile" href={tile} fill={y === 0 ? "#ffda30" : "white"} />
          </g>
        ))}
      </g>
      <image href="/icon-ui.png" width={640} height={640} clipPath={shield} />
      <g mask={foreground}>
        <path className="brand-logo-sheen" d="M-250 0H-110L-255 640H-395Z" fill={gold} />
      </g>
    </svg>
  );
}
