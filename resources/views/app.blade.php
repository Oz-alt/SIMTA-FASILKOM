<!DOCTYPE html>
<html lang="id" translate="no" class="notranslate">
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta name="csrf-token" content="{{ csrf_token() }}">
        <meta name="google" content="notranslate">

        <title inertia>{{ (! config('app.name') || strcasecmp(trim((string) config('app.name')), 'Laravel') === 0) ? 'SIMONITA FASILKOM' : config('app.name') }}</title>

        <!-- Favicons (UNSRI) -->
        <link rel="icon" type="image/png" sizes="192x192" href="/images/unsri-icon.png?v=2">
        <link rel="icon" type="image/x-icon" href="/favicon.ico?v=2">
        <link rel="shortcut icon" href="/favicon.ico?v=2">
        <link rel="apple-touch-icon" href="/images/unsri-icon.png?v=2">

        <!-- Fonts -->
        <link rel="preconnect" href="https://fonts.googleapis.com">
        <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">

        <!-- Scripts -->
        @routes
        @viteReactRefresh
        @vite(['resources/js/app.jsx', "resources/js/Pages/{$page['component']}.jsx"])
        @inertiaHead
    </head>
    <body class="font-sans antialiased notranslate" translate="no">
        <div
            id="simta-boot-loader"
            style="position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;background:rgba(248,250,252,0.94);backdrop-filter:blur(6px);"
            aria-label="Memuat SIMONITA"
        >
            <style>
                .simta-boot-wordmark{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:0.08em;margin:0.25em 0;font-size:clamp(24px,6.5vw,42px);line-height:1}
                .simta-boot-dash{animation:simtaBootDashArray 2s ease-in-out infinite,simtaBootDashOffset 2s linear infinite}
                .simta-boot-spin{animation:simtaBootSpinDashArray 2s ease-in-out infinite,simtaBootSpinRotate 8s ease-in-out infinite,simtaBootDashOffset 2s linear infinite;transform-box:fill-box;transform-origin:center}
                @keyframes simtaBootDashArray{0%{stroke-dasharray:0 1 359 0}50%{stroke-dasharray:0 359 1 0}100%{stroke-dasharray:359 1 0 0}}
                @keyframes simtaBootSpinDashArray{0%{stroke-dasharray:270 90}50%{stroke-dasharray:0 360}100%{stroke-dasharray:270 90}}
                @keyframes simtaBootDashOffset{0%{stroke-dashoffset:365}100%{stroke-dashoffset:5}}
                @keyframes simtaBootSpinRotate{0%{rotate:0deg}12.5%,25%{rotate:270deg}37.5%,50%{rotate:540deg}62.5%,75%{rotate:810deg}87.5%,100%{rotate:1080deg}}
            </style>
            <div style="display:flex;flex-direction:column;align-items:center;gap:12px;background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:24px 32px;max-width:calc(100vw - 2rem);box-shadow:0 20px 50px rgba(15,23,42,0.12);">
                <div class="simta-boot-wordmark" aria-hidden="true">
                    <svg height="0" width="0" viewBox="0 0 64 64" style="position:absolute;width:0;height:0;overflow:hidden;">
                        <defs>
                            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id="simta-boot-grad-1">
                                <stop stop-color="#312E81"></stop>
                                <stop offset="0.5" stop-color="#2563EB"></stop>
                                <stop offset="1" stop-color="#06B6D4"></stop>
                            </linearGradient>
                            <linearGradient gradientUnits="userSpaceOnUse" y2="56" x2="56" y1="8" x1="8" id="simta-boot-grad-spin">
                                <stop stop-color="#F59E0B"></stop>
                                <stop offset="0.55" stop-color="#FBBF24"></stop>
                                <stop offset="1" stop-color="#4F46E5"></stop>
                                <animateTransform repeatCount="indefinite" keySplines=".42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1;.42,0,.58,1" keyTimes="0; 0.125; 0.25; 0.375; 0.5; 0.625; 0.75; 0.875; 1" dur="8s" values="0 30 32;-270 30 32;-270 30 32;-540 30 32;-540 30 32;-810 30 32;-810 30 32;-1080 30 32;-1080 30 32" type="rotate" attributeName="gradientTransform"></animateTransform>
                            </linearGradient>
                            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id="simta-boot-grad-2">
                                <stop stop-color="#0891B2"></stop>
                                <stop offset="0.5" stop-color="#0EA5E9"></stop>
                                <stop offset="1" stop-color="#10B981"></stop>
                            </linearGradient>
                            <linearGradient gradientUnits="userSpaceOnUse" y2="58" x2="54" y1="6" x1="6" id="simta-boot-grad-3">
                                <stop stop-color="#4F46E5"></stop>
                                <stop offset="0.55" stop-color="#3B82F6"></stop>
                                <stop offset="1" stop-color="#06B6D4"></stop>
                            </linearGradient>
                        </defs>
                    </svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 54 64" style="height:1em;width:0.84375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-1)" d="M 42 17 C 42 11 35 10 27 10 C 17 10 12 14 12 20 C 12 27 18 30 27 32 C 36 34 42 37 42 44 C 42 50 37 54 27 54 C 19 54 12 52 12 46" pathLength="360" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 64" style="height:1em;width:0.375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-3)" d="M 12 10 V 54" pathLength="360" style="animation-delay:0.08s;" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 60 64" style="height:1em;width:0.9375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-1)" d="M 10 54 V 10 L 30 38 L 50 10 V 54" pathLength="360" style="animation-delay:0.16s;" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 60 64" style="height:1em;width:0.9375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="9.5" stroke="url(#simta-boot-grad-spin)" d="M 30 32 m 0 -22 a 22 22 0 1 1 0 44 a 22 22 0 1 1 0 -44" pathLength="360" class="simta-boot-spin"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 54 64" style="height:1em;width:0.84375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-3)" d="M 10 54 V 10 L 44 54 V 10" pathLength="360" style="animation-delay:0.24s;" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 64" style="height:1em;width:0.375em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-2)" d="M 12 10 V 54" pathLength="360" style="animation-delay:0.32s;" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 52 64" style="height:1em;width:0.8125em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-1)" d="M 8 10 H 44 M 26 10 V 54" pathLength="360" style="animation-delay:0.4s;" class="simta-boot-dash"></path></svg>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 56 64" style="height:1em;width:0.875em;flex-shrink:0;overflow:visible;"><path stroke-linejoin="round" stroke-linecap="round" stroke-width="8.5" stroke="url(#simta-boot-grad-2)" d="M 9 54 L 28 10 L 47 54 M 15.5 39 H 40.5" pathLength="360" style="animation-delay:0.48s;" class="simta-boot-dash"></path></svg>
                </div>
                <p style="margin:0;font-size:13px;font-weight:600;color:#334155;">Memuat SIMONITA FASILKOM...</p>
            </div>
        </div>
        @inertia
    </body>
</html>
