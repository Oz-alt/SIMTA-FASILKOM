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
        @inertia
    </body>
</html>
