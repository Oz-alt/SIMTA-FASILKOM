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
            <div style="display:flex;flex-direction:column;align-items:center;gap:12px;background:#ffffff;border:1px solid #e2e8f0;border-radius:24px;padding:24px 32px;box-shadow:0 20px 50px rgba(15,23,42,0.12);">
                <svg xmlns="http://www.w3.org/2000/svg" height="200px" width="200px" viewBox="0 0 200 200" class="pencil" style="color:#2563eb;width:6.5em;height:6.5em;" aria-hidden="true">
                    <defs>
                        <clipPath id="pencil-eraser-boot">
                            <rect height="30" width="30" ry="5" rx="5"></rect>
                        </clipPath>
                    </defs>
                    <circle transform="rotate(-113,100,100)" stroke-linecap="round" stroke-dashoffset="439.82" stroke-dasharray="439.82 439.82" stroke-width="2" stroke="currentColor" fill="none" r="70" class="pencil__stroke"></circle>
                    <g transform="translate(100,100)" class="pencil__rotate">
                        <g fill="none">
                            <circle transform="rotate(-90)" stroke-dashoffset="402" stroke-dasharray="402.12 402.12" stroke-width="30" stroke="hsl(223,90%,50%)" r="64" class="pencil__body1"></circle>
                            <circle transform="rotate(-90)" stroke-dashoffset="465" stroke-dasharray="464.96 464.96" stroke-width="10" stroke="hsl(223,90%,60%)" r="74" class="pencil__body2"></circle>
                            <circle transform="rotate(-90)" stroke-dashoffset="339" stroke-dasharray="339.29 339.29" stroke-width="10" stroke="hsl(223,90%,40%)" r="54" class="pencil__body3"></circle>
                        </g>
                        <g transform="rotate(-90) translate(49,0)" class="pencil__eraser">
                            <g class="pencil__eraser-skew">
                                <rect height="30" width="30" ry="5" rx="5" fill="hsl(223,90%,70%)"></rect>
                                <rect clip-path="url(#pencil-eraser-boot)" height="30" width="5" fill="hsl(223,90%,60%)"></rect>
                                <rect height="20" width="30" fill="hsl(223,10%,90%)"></rect>
                                <rect height="20" width="15" fill="hsl(223,10%,70%)"></rect>
                                <rect height="20" width="5" fill="hsl(223,10%,80%)"></rect>
                                <rect height="2" width="30" y="6" fill="hsla(223,10%,10%,0.2)"></rect>
                                <rect height="2" width="30" y="13" fill="hsla(223,10%,10%,0.2)"></rect>
                            </g>
                        </g>
                        <g transform="rotate(-90) translate(49,-30)" class="pencil__point">
                            <polygon points="15 0,30 30,0 30" fill="hsl(33,90%,70%)"></polygon>
                            <polygon points="15 0,6 30,0 30" fill="hsl(33,90%,50%)"></polygon>
                            <polygon points="15 0,20 10,10 10" fill="hsl(223,10%,10%)"></polygon>
                        </g>
                    </g>
                </svg>
                <p style="margin:0;font-size:13px;font-weight:600;color:#334155;">Memuat SIMONITA FASILKOM...</p>
            </div>
        </div>
        @inertia
    </body>
</html>
