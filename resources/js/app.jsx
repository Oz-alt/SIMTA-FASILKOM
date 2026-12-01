import '../css/app.css';
import './bootstrap';

import { createInertiaApp } from '@inertiajs/react';
import { resolvePageComponent } from 'laravel-vite-plugin/inertia-helpers';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from './context/AuthContext.jsx';
import SmoothScrollLenis from './Components/common/SmoothScrollLenis.jsx';
import GlobalPageLoader from './Components/common/GlobalPageLoader.jsx';
import AppLayout from './Components/layout/AppLayout.jsx';
import AuthLayout from './Layouts/AuthLayout.jsx';
import ErrorBoundary from './Components/common/ErrorBoundary.jsx';

// Proteksi DOM terhadap mutasi ekstensi browser / Google Translate agar tidak memicu error removeChild / insertBefore
if (typeof Node === 'function' && Node.prototype) {
    const originalRemoveChild = Node.prototype.removeChild;
    Node.prototype.removeChild = function (child) {
        if (child && child.parentNode !== this) {
            return child;
        }
        return originalRemoveChild.apply(this, arguments);
    };

    const originalInsertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function (newNode, referenceNode) {
        if (referenceNode && referenceNode.parentNode !== this) {
            return newNode;
        }
        return originalInsertBefore.apply(this, arguments);
    };
}

const rawEnvAppName = String(import.meta.env.VITE_APP_NAME || '').trim();
const appName =
    !rawEnvAppName || rawEnvAppName.toLowerCase() === 'laravel'
        ? 'SIMONITA FASILKOM'
        : rawEnvAppName;

createInertiaApp({
    title: (title) => {
        const cleanTitle = String(title || '').trim();
        if (!cleanTitle || cleanTitle.toLowerCase() === 'laravel') {
            return appName;
        }
        if (cleanTitle.toLowerCase().includes('simonita')) {
            return cleanTitle;
        }
        return `${cleanTitle} - ${appName}`;
    },
    resolve: async (name) => {
        const page = await resolvePageComponent(
            `./Pages/${name}.jsx`,
            import.meta.glob('./Pages/**/*.jsx'),
        );
        if (!page.default.layout) {
            const isAuthPage = 
                name.startsWith('Auth/') || 
                name === 'LoginPage' || 
                name === 'RegisterPage';

            page.default.layout = isAuthPage
                ? ((pageComponent) => <AuthLayout children={pageComponent} />)
                : ((pageComponent) => <AppLayout children={pageComponent} />);
        }
        return page;
    },
    setup({ el, App, props }) {
        const root = createRoot(el);

        root.render(
            <ErrorBoundary>
                <AuthProvider>
                    <SmoothScrollLenis>
                        <GlobalPageLoader />
                        <App {...props} />
                    </SmoothScrollLenis>
                </AuthProvider>
            </ErrorBoundary>
        );

        try {
            const bootLoader = document.getElementById('simta-boot-loader');
            if (bootLoader) {
                bootLoader.remove();
            }
        } catch {}
    },
    progress: {
        color: '#2563eb',
        showSpinner: false,
    },
});
