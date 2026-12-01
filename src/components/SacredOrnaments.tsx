import React from 'react';

export const CelestialCrescentMark: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => (
  <svg
    viewBox="0 0 32 32"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M19.5 6.2C14.1 6.7 9.8 11.2 9.8 16.7C9.8 22.5 14.5 27.2 20.3 27.2C22.4 27.2 24.4 26.5 26 25.4C24.7 25.8 23.3 26 21.8 25.8C16.8 25.1 13.3 20.5 14 15.5C14.5 11.4 16.9 7.9 19.5 6.2Z"
      fill="#B07D16"
    />
    <path
      d="M22 7.5L23 10.6L26.1 11.6L23 12.6L22 15.7L21 12.6L17.9 11.6L21 10.6L22 7.5Z"
      fill="#6D3EC2"
    />
  </svg>
);

export const LunarPhaseDivider: React.FC<{ label?: string }> = ({ label }) => (
  <div className="my-10 flex items-center gap-4" aria-hidden="true">
    <div className="h-px flex-1 bg-[#E3D9EE]" />
    {label && (
      <span className="text-[11px] font-medium tracking-[0.16em] uppercase text-[#7D6E96]">
        {label}
      </span>
    )}
    <div className="h-px flex-1 bg-[#E3D9EE]" />
  </div>
);

export const TarotCardBackOrnament: React.FC = () => (
  <div className="w-full h-full rounded-xl bg-[#FAF8FC] border border-[#D8CCE8] p-4 flex flex-col items-center justify-center text-center">
    <CelestialCrescentMark className="w-10 h-10 mb-3" />
    <p className="font-display text-sm tracking-[0.16em] uppercase text-[#5C4D73]">
      Magia &amp; Oráculo
    </p>
    <p className="text-[11px] text-[#7D6E96] mt-1">Toque para revelar</p>
  </div>
);
