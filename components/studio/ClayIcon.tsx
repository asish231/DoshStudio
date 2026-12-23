/**
 * Dodo studio — Copyright (c) 2026 Asish Kumar Sharma. All rights reserved.
 *
 * Official brand SVG marks for LLM & image models (Codex, OpenAI GPT Image 2,
 * ASI:One / Artificial Superintelligence Alliance, Google Gemini, Nano Banana, FLUX),
 * plus restrained matte claymorphic glyphs for the studio tool rail and inspector tabs.
 */
'use client';

import React from 'react';
import type { ModelIconKey } from '@/lib/models';
import type { LlmProviderPreference, ResolvedLlmProvider } from '@/lib/llm-providers';
import type { RightPanelTab, StudioTool } from '@/lib/types';

export function ClayBrandMark({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <span
      className={`clay-tile-active inline-flex shrink-0 items-center justify-center rounded-[8px] ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
        <rect x="4" y="5" width="11" height="14" rx="4.5" fill="#FFFFFF" fillOpacity="0.24" stroke="#FFFFFF" strokeWidth="1.6" />
        <circle cx="15" cy="12" r="4.5" fill="#FFFFFF" fillOpacity="0.92" />
      </svg>
    </span>
  );
}

/** Official OpenAI spiral mark (GPT Image 2) */
export function OpenAIIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
    </svg>
  );
}

/** Official OpenAI Codex mark */
export function CodexIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path clipRule="evenodd" d="M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z" />
    </svg>
  );
}

/** Artificial Superintelligence Alliance (ASI:One / ASI1 Ultra) 7-node metaball mark */
export function AsiOneIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      {/* Left 3-lobe cluster */}
      <circle cx="3.6" cy="12" r="2.55" />
      <circle cx="7.9" cy="6.2" r="2.55" />
      <circle cx="7.9" cy="17.8" r="2.55" />
      <path d="M5.1 10.1C6.4 9.5 7 8.4 7.1 7.2L9.4 8.5C7.9 10.5 7.9 13.5 9.4 15.5L7.1 16.8C7 15.6 6.4 14.5 5.1 13.9V10.1Z" />
      {/* Center core node */}
      <circle cx="12" cy="12" r="2.55" />
      {/* Right 3-lobe cluster */}
      <circle cx="20.4" cy="12" r="2.55" />
      <circle cx="16.1" cy="6.2" r="2.55" />
      <circle cx="16.1" cy="17.8" r="2.55" />
      <path d="M18.9 10.1C17.6 9.5 17 8.4 16.9 7.2L14.6 8.5C16.1 10.5 16.1 13.5 14.6 15.5L16.9 16.8C17 15.6 17.6 14.5 18.9 13.9V10.1Z" />
    </svg>
  );
}

/** Official Google Gemini 4-point star mark */
export function GeminiIcon({ className = 'h-4 w-4', colored = true }: { className?: string; colored?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        fill={colored ? '#3186FF' : 'currentColor'}
        fillRule="evenodd"
        d="M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z"
      />
    </svg>
  );
}

/** Official LobeHub Nano Banana mark */
export function NanoBananaIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M1.5 19.824c0-.548.444-.992.991-.992h.744a.991.991 0 010 1.983H2.49a.991.991 0 01-.991-.991z" fill="#D9822B" />
      <path d="M14.837 13.5h7.076c.522 0 .784-.657.413-1.044l-1.634-1.704a3.183 3.183 0 00-4.636 0l-1.633 1.704c-.37.385-.107 1.044.414 1.044zM3.587 13.5h7.076c.521 0 .784-.659.414-1.044l-1.635-1.704a3.183 3.183 0 00-4.636 0l-1.633 1.704c-.37.385-.107 1.044.414 1.044z" fill="#EAB308" />
      <path d="M12.525 1.521c3.69-.53 5.97 8.923 4.309 12.744-1.662 3.82-5.248 4.657-9.053 6.152a3.49 3.49 0 01-1.279.244c-1.443 0-2.227 1.187-2.774-.282-.707-1.9.22-4.031 2.069-4.757 2.014-.79 3.084-2.308 3.89-4.364.82-2.096.877-2.956.873-5.241-.003-1.827-.123-4.195 1.965-4.496z" fill="#FDE68A" />
      <path d="M16.834 14.264l-7.095-3.257c-.815 1.873-2.29 3.308-4.156 4.043-2.16.848-3.605 3.171-2.422 5.54 2.364 4.727 13.673-.05 13.673-6.325z" fill="#F59E0B" />
      <path clipRule="evenodd" d="M13.68 12.362c.296.094.46.41.365.707-1.486 4.65-5.818 6.798-9.689 6.997a.562.562 0 11-.057-1.124c3.553-.182 7.372-2.138 8.674-6.216a.562.562 0 01.707-.364z" fill="#B45309" fillRule="evenodd" />
      <path d="M17.43 19.85l-7.648-8.835h6.753c1.595.08 2.846 1.433 2.846 3.073v5.664c0 .997-.898 1.302-1.95.098z" fill="#FACC15" />
    </svg>
  );
}

/** Official LobeHub FLUX mark (Black Forest Labs) */
export function FluxIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M0 20.683L12.01 2.5 24 20.683h-2.233L12.009 5.878 3.471 18.806h12.122l1.239 1.877H0z" />
      <path d="M8.069 16.724l2.073-3.115 2.074 3.115H8.069zM18.24 20.683l-5.668-8.707h2.177l5.686 8.707h-2.196zM19.74 11.676l2.13-3.19 2.13 3.19h-4.26z" />
    </svg>
  );
}

/** Official LobeHub Black Forest Labs mark (FLUX Dev) */
export function BflIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" fillRule="evenodd" aria-hidden="true">
      <path d="M17.113 10.248H14.56l-2.553-3.616-7.963 11.27h2.558l5.405-7.654h2.552l-5.404 7.653h2.565l5.392-7.653L24 20h-4.03v-2.091l-2.857-4.044-2.842 4.037V20H0L12.008 3l5.105 7.249z" />
    </svg>
  );
}

export function AutoRouteIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <circle cx="7" cy="12" r="2.7" stroke="currentColor" strokeWidth="1.9" />
      <circle cx="17" cy="7" r="2.4" fill="currentColor" />
      <circle cx="17" cy="17" r="2.4" stroke="currentColor" strokeWidth="1.9" />
      <path d="M9.6 10.8l5-2.6M9.6 13.2l5 2.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Antigravity (AGY CLI) geometric triangle-spark mark */
export function AgyIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path d="M12 3.2L20 19.6h-3.6L12 10.1 7.6 19.6H4L12 3.2Z" fill="currentColor" />
      <circle cx="12" cy="16.8" r="2.2" fill="#3186FF" />
    </svg>
  );
}

export function ClayModelBadge({
  iconKey,
  size = 'sm',
  bare = false,
}: {
  iconKey: ModelIconKey | 'auto';
  size?: 'xs' | 'sm' | 'md';
  bare?: boolean;
}) {
  const glyphCls =
    size === 'xs' ? 'h-3.5 w-3.5' : size === 'md' ? 'h-[18px] w-[18px]' : 'h-4 w-4';
  const boxCls =
    size === 'xs'
      ? 'h-4 w-4'
      : size === 'md'
      ? 'h-6 w-6 rounded-[7px]'
      : 'h-5 w-5 rounded-[6px]';

  const glyph =
    iconKey === 'banana' ? (
      <NanoBananaIcon className={glyphCls} />
    ) : iconKey === 'sparkles' ? (
      <OpenAIIcon className={`${glyphCls} text-[#111111]`} />
    ) : iconKey === 'zap' ? (
      <FluxIcon className={`${glyphCls} text-[#111111]`} />
    ) : iconKey === 'aperture' ? (
      <BflIcon className={`${glyphCls} text-[#111111]`} />
    ) : iconKey === 'codex' ? (
      <CodexIcon className={`${glyphCls} text-[#111111]`} />
    ) : iconKey === 'agy' ? (
      <AgyIcon className={`${glyphCls} text-[#111111]`} />
    ) : (
      <AutoRouteIcon className={`${glyphCls} text-[#111111]`} />
    );

  if (bare) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center" aria-hidden="true">
        {glyph}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-[#F4F4F6] ${boxCls}`}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}

export function ClayProviderBadge({
  provider,
  size = 'sm',
  bare = false,
}: {
  provider: LlmProviderPreference | ResolvedLlmProvider;
  size?: 'xs' | 'sm' | 'md';
  bare?: boolean;
}) {
  const glyphCls =
    size === 'xs' ? 'h-3.5 w-3.5' : size === 'md' ? 'h-[18px] w-[18px]' : 'h-4 w-4';
  const boxCls =
    size === 'xs'
      ? 'h-4 w-4'
      : size === 'md'
      ? 'h-6 w-6 rounded-[7px]'
      : 'h-5 w-5 rounded-[6px]';

  const glyph =
    provider === 'codex' ? (
      <CodexIcon className={`${glyphCls} text-[#111111]`} />
    ) : provider === 'asi-ultra' ? (
      <AsiOneIcon className={`${glyphCls} text-[#111111]`} />
    ) : provider === 'gemini' ? (
      <GeminiIcon className={glyphCls} colored />
    ) : (
      <AutoRouteIcon className={`${glyphCls} text-[#111111]`} />
    );

  if (bare) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center" aria-hidden="true">
        {glyph}
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center bg-[#F4F4F6] ${boxCls}`}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}

export function ClayToolGlyph({
  tool,
  active = false,
}: {
  tool: StudioTool;
  active?: boolean;
}) {
  const stroke = active ? '#FFFFFF' : '#27272A';
  const fill = active ? 'rgba(255,255,255,0.22)' : 'rgba(17,17,24,0.09)';
  const solid = active ? '#FFFFFF' : '#3F3F46';

  return (
    <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" aria-hidden="true">
      {tool === 'select' && (
        <path d="M6.2 4.3L18.4 10.6c.9.5.8 1.8-.2 2.1l-4.9 1.4-1.8 4.8c-.4 1-1.7 1-2.1 0L4.8 5.9c-.4-1 .5-2 1.4-1.6Z" fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
      )}
      {tool === 'marquee-rect' && (
        <>
          <rect x="5" y="5" width="14" height="14" rx="3.2" fill={fill} />
          <rect x="5" y="5" width="14" height="14" rx="3.2" stroke={stroke} strokeWidth="1.7" strokeDasharray="3.2 2.4" />
        </>
      )}
      {tool === 'marquee-ellipse' && (
        <>
          <ellipse cx="12" cy="12" rx="7.2" ry="6.2" fill={fill} />
          <ellipse cx="12" cy="12" rx="7.2" ry="6.2" stroke={stroke} strokeWidth="1.7" strokeDasharray="3.2 2.4" />
        </>
      )}
      {tool === 'lasso' && (
        <>
          <path d="M12.2 4.8c4.6 0 7.6 2.7 7.1 6.4-.4 3.2-3.4 5.2-7.6 5.2-4.1 0-7.2-2.1-6.9-5.6.3-3.5 3.3-6 7.4-6Z" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <circle cx="9.2" cy="16.5" r="2.1" fill={solid} />
          <path d="M9.4 18.6c.4 1.6 1.8 2 3.1 1.6" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {tool === 'magic-wand' && (
        <>
          <path d="M5.5 18.5L15.8 8.2" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M13.2 10.8L15.8 8.2" stroke={active ? '#FCD34D' : '#B45309'} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="17.8" cy="5.6" r="1.35" fill={solid} />
          <circle cx="19.3" cy="10.2" r="1.05" fill={solid} fillOpacity="0.8" />
          <circle cx="12.6" cy="5.2" r="1.05" fill={solid} fillOpacity="0.8" />
        </>
      )}
      {tool === 'sam-point' && (
        <>
          <circle cx="12" cy="12" r="6.6" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <path d="M12 3.2v3.3M12 17.5v3.3M3.2 12h3.3M17.5 12h3.3" stroke={stroke} strokeWidth="1.65" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2.2" fill={solid} />
        </>
      )}
      {tool === 'brush' && (
        <>
          <path d="M13.6 5.4l5 5-6.9 6.9a2.8 2.8 0 0 1-2 .8H7.2v-2.5a2.8 2.8 0 0 1 .8-2l5.6-8.2Z" fill={fill} stroke={stroke} strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M7.2 18.1c-1.5.5-2.6.9-2.8 1.6 1.5.2 2.9-.2 4-.9" stroke={stroke} strokeWidth="1.65" strokeLinecap="round" />
          <path d="M12.4 7.2l4.4 4.4" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
      {tool === 'eraser' && (
        <>
          <rect x="4.8" y="8.2" width="14.4" height="8.6" rx="2.8" transform="rotate(-32 12 12.5)" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <path d="M9.6 10.6l4.6 6.4" stroke={stroke} strokeWidth="1.6" />
          <path d="M11 19.2h7.6" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
      {tool === 'clone' && (
        <>
          <rect x="7" y="4.5" width="10" height="5.2" rx="2.6" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <path d="M9.5 9.7v3.4h5V9.7" stroke={stroke} strokeWidth="1.65" />
          <rect x="5" y="13.1" width="14" height="4.8" rx="2.2" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <path d="M6.6 20h10.8" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" />
        </>
      )}
      {tool === 'heal' && (
        <>
          <rect x="3.6" y="8.4" width="16.8" height="7.2" rx="3.6" transform="rotate(-40 12 12)" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <circle cx="10.8" cy="11.2" r="0.95" fill={solid} />
          <circle cx="13.2" cy="12.8" r="0.95" fill={solid} />
          <circle cx="12.9" cy="10.4" r="0.8" fill={solid} fillOpacity="0.7" />
          <circle cx="11.1" cy="13.6" r="0.8" fill={solid} fillOpacity="0.7" />
        </>
      )}
      {tool === 'dodge' && (
        <>
          <circle cx="10.6" cy="9.6" r="4.9" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <path d="M14.2 13.4l4.6 5" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
        </>
      )}
      {tool === 'fill' && (
        <>
          <path d="M11 4.6l7.2 7.2a2.2 2.2 0 0 1 0 3.1l-3.4 3.4a2.2 2.2 0 0 1-3.1 0L4.5 11.1a2.2 2.2 0 0 1 0-3.1L7.9 4.6a2.2 2.2 0 0 1 3.1 0Z" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <path d="M18.9 15.2c1.1 1.4 1.6 2.5 1.6 3.2a1.7 1.7 0 0 1-3.4 0c0-.7.6-1.8 1.8-3.2Z" fill={solid} />
        </>
      )}
      {tool === 'shape-rect' && (
        <rect x="4.8" y="4.8" width="14.4" height="14.4" rx="3.8" fill={fill} stroke={stroke} strokeWidth="1.75" />
      )}
      {tool === 'text' && (
        <>
          <path d="M5.5 7.2V5.5h13v1.7" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12 5.7v12.8" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
          <path d="M8.8 18.8h6.4" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
        </>
      )}
      {tool === 'crop' && (
        <>
          <rect x="7" y="7" width="10" height="10" rx="1.6" fill={fill} />
          <path d="M7.2 3.8v11.6c0 .8.6 1.4 1.4 1.4h11.6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M3.8 7.2h11.6c.8 0 1.4.6 1.4 1.4v11.6" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {tool === 'pan' && (
        <path d="M8.4 12.2V6.6a1.4 1.4 0 0 1 2.8 0v4.2m0-5.4a1.4 1.4 0 0 1 2.8 0v5.4m0-4.2a1.4 1.4 0 0 1 2.8 0v6.6c0 4.2-2.6 6.4-6 6.4-2.7 0-4.4-1.3-5.8-3.8l-1.5-2.6a1.4 1.4 0 0 1 2.4-1.4l1.1 1.6" fill={fill} stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {tool === 'zoom' && (
        <>
          <circle cx="10.8" cy="10.8" r="5.6" fill={fill} stroke={stroke} strokeWidth="1.7" />
          <path d="M15 15l4.2 4.2" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

export function ClayTabGlyph({
  tab,
  active = false,
}: {
  tab: RightPanelTab;
  active?: boolean;
}) {
  const stroke = active ? '#FFFFFF' : '#3F3F46';
  const fill = active ? 'rgba(255,255,255,0.24)' : 'rgba(17,17,24,0.09)';

  return (
    <svg viewBox="0 0 24 24" className="h-[16px] w-[16px]" fill="none" aria-hidden="true">
      {tab === 'chat' && (
        <>
          <path d="M5 7.5a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5.8a3 3 0 0 1-3 3h-5.6L6.6 19.6a.6.6 0 0 1-1-.45V16.2A3 3 0 0 1 5 14.3V7.5Z" fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
          <circle cx="9.2" cy="10.6" r="1.05" fill={stroke} />
          <circle cx="12.2" cy="10.6" r="1.05" fill={stroke} />
          <circle cx="15.2" cy="10.6" r="1.05" fill={stroke} />
        </>
      )}
      {tab === 'segments' && (
        <>
          <rect x="4.5" y="4.5" width="6.5" height="6.5" rx="2" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <rect x="13" y="4.5" width="6.5" height="6.5" rx="2" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <rect x="4.5" y="13" width="6.5" height="6.5" rx="2" fill={fill} stroke={stroke} strokeWidth="1.65" />
          <rect x="13" y="13" width="6.5" height="6.5" rx="2" fill={stroke} fillOpacity={active ? '0.85' : '0.35'} stroke={stroke} strokeWidth="1.65" />
        </>
      )}
      {tab === 'layers' && (
        <>
          <path d="M12 4.5l7.8 4L12 12.5 4.2 8.5 12 4.5Z" fill={fill} stroke={stroke} strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M4.6 12.6L12 16.4l7.4-3.8" stroke={stroke} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.6 16.2L12 20l7.4-3.8" stroke={stroke} strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      {tab === 'adjust' && (
        <>
          <path d="M5 7h14M5 12h14M5 17h14" stroke={stroke} strokeWidth="1.65" strokeLinecap="round" />
          <circle cx="9.2" cy="7" r="2.2" fill={active ? '#FFFFFF' : '#F4F4F6'} stroke={stroke} strokeWidth="1.65" />
          <circle cx="15.2" cy="12" r="2.2" fill={active ? '#FFFFFF' : '#F4F4F6'} stroke={stroke} strokeWidth="1.65" />
          <circle cx="10.8" cy="17" r="2.2" fill={active ? '#FFFFFF' : '#F4F4F6'} stroke={stroke} strokeWidth="1.65" />
        </>
      )}
      {tab === 'agent' && (
        <>
          <path d="M12 3.8l6.8 2.6v5.2c0 4.3-2.9 7.2-6.8 8.6-3.9-1.4-6.8-4.3-6.8-8.6V6.4L12 3.8Z" fill={fill} stroke={stroke} strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M9.1 12.1l2 2 3.8-4" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
}

export function ClayChatEmptyIcon() {
  return (
    <span
      className="clay-tile inline-flex h-11 w-11 items-center justify-center rounded-[14px]"
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
        <path d="M5 7.5a3.2 3.2 0 0 1 3.2-3.2h7.6A3.2 3.2 0 0 1 19 7.5v5.6a3.2 3.2 0 0 1-3.2 3.2h-5.3L6.4 19.6a.65.65 0 0 1-1.05-.5v-2.9A3.2 3.2 0 0 1 5 14.3V7.5Z" fill="#18181B" fillOpacity="0.1" stroke="#18181B" strokeWidth="1.7" strokeLinejoin="round" />
        <circle cx="9.2" cy="10.5" r="1.15" fill="#18181B" />
        <circle cx="12.2" cy="10.5" r="1.15" fill="#18181B" />
        <circle cx="15.2" cy="10.5" r="1.15" fill="#18181B" />
      </svg>
    </span>
  );
}
