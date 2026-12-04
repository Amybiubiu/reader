(function() {
    if (window.__slImtOriginalBridge && window.WebViewJavascriptBridge && window.WebViewJavascriptBridge.__slImtShim) {
        return 'already';
    }

    var nativeHandler = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.imtBridge;
    var handlers = {};
    var nativeCallbacks = {};
    var gmRequests = {};
    var gmValueListeners = {};
    var gmValueListenerId = 1;
    var handlerCalls = {};
    var handlerCallOrder = [];
    var diagnosticEvents = [];
    var uniqueId = 1;
    // WebKit content worlds share DOM storage with the page. Keep GM values in this world.
    var gmValues = Object.create(null);

    // The mobile userscript sends commands and responses on document CustomEvents.
    // Keep that command channel inside the content world as well as the native handler.
    var bridgeEvents = new EventTarget();
    var addDocumentListener = document.addEventListener.bind(document);
    var removeDocumentListener = document.removeEventListener.bind(document);
    var dispatchDocumentEvent = document.dispatchEvent.bind(document);
    function isBridgeEvent(name) {
        return typeof name === 'string' && name.indexOf('immersiveTranslateDocumentMessage') === 0;
    }
    document.addEventListener = function(name, listener, options) {
        if (isBridgeEvent(name)) { return bridgeEvents.addEventListener(name, listener, options); }
        return addDocumentListener(name, listener, options);
    };
    document.removeEventListener = function(name, listener, options) {
        if (isBridgeEvent(name)) { return bridgeEvents.removeEventListener(name, listener, options); }
        return removeDocumentListener(name, listener, options);
    };
    document.dispatchEvent = function(event) {
        if (isBridgeEvent(event.type)) { return bridgeEvents.dispatchEvent(event); }
        return dispatchDocumentEvent(event);
    };

    function post(command, args) {
        if (!nativeHandler || typeof nativeHandler.postMessage !== 'function') {
            return false;
        }
        nativeHandler.postMessage({ command: command, args: args || {} });
        return true;
    }

    function nextId(prefix) {
        uniqueId += 1;
        return prefix + '_' + uniqueId + '_' + Date.now();
    }

    function isBlockedFeatureNode(node) {
        if (!node || node.nodeType !== 1) { return false; }
        var id = node.id || '';
        var src = node.src || node.getAttribute && node.getAttribute('src') || '';
        return id === 'imt-image-inject'
            || id === 'imt-subtitles-inject'
            || src.indexOf('/image/inject.js') !== -1
            || src.indexOf('/video-subtitle/inject.js') !== -1;
    }

    var productUISelectors = [
        '#immersive-translate-popup',
        '#immersive-translate-float-ball',
        '.immersive-translate-float-ball',
        '.immersive-translate-float-ball-wrapper',
        '.immersive-translate-error-modal-shadow-root',
        '.immersive-translate-error-toast',
        '#immersive-translate-modal-root',
        '#immersive-translate-popup-root',
        '[id*="immersive-translate"][id*="modal"]',
        '[id*="immersive-translate"][id*="popup"]',
        '[id*="immersive-translate"][id*="toast"]',
        '[id*="immersive-translate"][id*="float"]',
        '[id^="immersive-translate-popup"]',
        '[id^="immersive-translate-float-ball"]',
        '[class*="immersive-translate-popup"]',
        '[class*="immersive-translate-modal"]',
        '[class*="immersive-translate-toast"]',
        '[class*="immersive-translate-float"]',
        '[class*="immersive-translate-error-modal"]',
        '[class*="imt-popup"]',
        '[class*="imt-modal"]',
        '[class*="imt-toast"]',
        '[class*="imt-float"]',
        '[role="status"][class*="imt-notranslate"]',
        '[aria-live][class*="imt-notranslate"]'
    ];
    var translationInlineSelector = [
        '.immersive-translate-error',
        '.immersive-translate-target-wrapper',
        '.immersive-translate-target-translation-block-wrapper',
        '.immersive-translate-target-inner',
        '.immersive-translate-error-wrapper',
        '.immersive-translate-error-indicator',
        '.immersive-translate-clickable-button',
        '.immersive-translate-tooltip',
        '.immersive-translate-tooltip-content'
    ].join(',');
    var productUIObserver = null;
    var pageScrollStyleBeforeUserscript = {
        bodyOverflow: document.body ? document.body.style.overflow : '',
        rootOverflow: document.documentElement ? document.documentElement.style.overflow : ''
    };
    var suppressedHandlerNames = {
        togglePopup: true,
        openPopup: true,
        closePopup: true,
        openImageTranslationFeedback: true,
        openWebTranslationFeedback: true,
        agreeProtocolAndRefreshPage: true,
        showErrorModal: true,
        translationUsageLimitHard: true,
        hiddenModal: true,
        ai_context_upgrade: true,
        subscriptionAct: true,
        translateImage: true,
        restoreImage: true
    };
    var blockedProductURLHosts = [
        'immersivetranslate.com',
        'immersivetranslate.cn',
        'immersive-translate.owenyoung.com',
        'imtintl.com',
        'dash.immersivetranslate.com',
        'app.immersivetranslate.com',
        'store.immersivetranslate.com',
        'onboarding.immersivetranslate.com',
        'download.immersivetranslate.com'
    ];
    var blockedProductURLPatterns = [
        /immersive-translate/i,
        /immersivetranslate/i,
        /imtintl/i,
        /\/pricing\b/i,
        /\/profile\b/i,
        /\/accounts\/login\b/i,
        /\/auth-done\b/i,
        /\/onboarding\b/i,
        /\/download\b/i,
        /\/uninstall\b/i,
        /\/reviews?\b/i,
        /github\.com\/immersive-translate/i,
        /chromewebstore\.google\.com\/detail\/immersive-translate/i,
        /addons\.mozilla\.org\/.*immersive-translate/i,
        /microsoftedge\.microsoft\.com\/addons\/detail\/immersive-translate/i
    ];

    function matchesSelector(node, selector) {
        try {
            return !!(node && node.matches && node.matches(selector));
        } catch (error) {
            return false;
        }
    }

    function hasTranslationInlineAncestor(node) {
        try {
            return !!(node && node.closest && node.closest(translationInlineSelector));
        } catch (error) {
            return false;
        }
    }

    function nodeToken(node) {
        if (!node || node.nodeType !== 1) { return ''; }
        var className = '';
        try {
            className = typeof node.className === 'string' ? node.className : (node.getAttribute('class') || '');
        } catch (error) {}
        return [
            node.id || '',
            className,
            node.getAttribute && node.getAttribute('role') || '',
            node.getAttribute && node.getAttribute('aria-label') || '',
            node.getAttribute && node.getAttribute('data-testid') || ''
        ].join(' ').toLowerCase();
    }

    function isKnownProductUINode(node) {
        if (!node || node.nodeType !== 1 || hasTranslationInlineAncestor(node)) { return false; }
        for (var i = 0; i < productUISelectors.length; i += 1) {
            if (matchesSelector(node, productUISelectors[i])) { return true; }
        }
        var token = nodeToken(node);
        return token.indexOf('immersive-translate') !== -1
            && /(popup|modal|toast|float|sheet|side-panel|sidepanel|feedback|upgrade|pro)/.test(token);
    }

    function hasProductUpsellText(node) {
        if (!node || node.nodeType !== 1 || hasTranslationInlineAncestor(node)) { return false; }
        var tagName = (node.tagName || '').toLowerCase();
        if (tagName === 'html' || tagName === 'body') { return false; }
        var text = '';
        try {
            text = (node.innerText || node.textContent || '').replace(/\s+/g, '');
        } catch (error) {}
        if (!text || text.length > 2000) { return false; }
        if (/免费翻译服务|升级为?PRO会员|PRO会员|Pro会员/i.test(text)) { return true; }
        if (/沉浸式翻译/.test(text) && /(会员|订阅|升级|PRO|Pro|网络出现问题|免费翻译)/.test(text)) { return true; }
        return /(免费翻译|网络出现问题)/.test(text) && /(PRO|Pro|会员|升级)/.test(text);
    }

    function isGlobalOverlayNode(node) {
        if (!node || node.nodeType !== 1) { return false; }
        var tagName = (node.tagName || '').toLowerCase();
        var role = node.getAttribute && (node.getAttribute('role') || '').toLowerCase();
        if (tagName === 'dialog' || role === 'dialog' || role === 'alertdialog') { return true; }
        try {
            var style = window.getComputedStyle(node);
            var position = style && style.position;
            var zIndex = parseInt(style && style.zIndex, 10);
            return (position === 'fixed' || position === 'sticky') && (isNaN(zIndex) || zIndex >= 1000);
        } catch (error) {
            return false;
        }
    }

    function shouldHideProductUINode(node) {
        return isKnownProductUINode(node) || (isGlobalOverlayNode(node) && hasProductUpsellText(node));
    }

    function restorePageScrollAfterSuppressingProductUI() {
        var body = document.body;
        var root = document.documentElement;
        if (!body || !root) { return; }

        // 沉浸式翻译的 Modal 会先把 body/html 锁住，再插入弹窗节点。
        // Guard 直接拦截或删除节点时，原 Modal 的关闭回调不会执行，因此在这里恢复注入前的样式。
        var hasImmersiveTranslateScrollLock = body.style.overflow === 'hidden'
            && root.style.overflow === 'unset';
        if (!hasImmersiveTranslateScrollLock) { return; }

        body.style.overflow = pageScrollStyleBeforeUserscript.bodyOverflow;
        root.style.overflow = pageScrollStyleBeforeUserscript.rootOverflow;
        pushDiagnosticEvent('product_ui_scroll_lock_restored', {
            bodyOverflow: pageScrollStyleBeforeUserscript.bodyOverflow,
            rootOverflow: pageScrollStyleBeforeUserscript.rootOverflow
        });
    }

    function hideProductUINode(node) {
        if (!shouldHideProductUINode(node)) { return false; }
        try {
            node.setAttribute('data-sl-imt-product-ui-hidden', 'true');
        } catch (error) {}
        try {
            node.remove();
            restorePageScrollAfterSuppressingProductUI();
            return true;
        } catch (error) {}
        try {
            node.style.setProperty('display', 'none', 'important');
            node.style.setProperty('visibility', 'hidden', 'important');
            node.style.setProperty('pointer-events', 'none', 'important');
            restorePageScrollAfterSuppressingProductUI();
            return true;
        } catch (error) {
            return false;
        }
    }

    function scanProductUI(root) {
        if (!root || (root.nodeType !== 1 && root.nodeType !== 11)) { return; }
        if (root.nodeType === 1 && hideProductUINode(root)) { return; }
        try {
            for (var i = 0; i < productUISelectors.length; i += 1) {
                root.querySelectorAll(productUISelectors[i]).forEach(hideProductUINode);
            }
            root.querySelectorAll('dialog,[role="dialog"],[role="alertdialog"],[role="alert"],[class*="modal"],[class*="toast"],[id*="modal"],[id*="toast"],[style*="fixed"],[style*="z-index"]').forEach(hideProductUINode);
        } catch (error) {}
        try {
            if (root.nodeType === 1 && root.shadowRoot) { scanProductUI(root.shadowRoot); }
        } catch (error) {}
    }

    function scheduleProductUIScan(node) {
        if (!node || node.nodeType !== 1) { return; }
        setTimeout(function() { scanProductUI(node); }, 0);
        if (window.requestAnimationFrame) {
            window.requestAnimationFrame(function() { scanProductUI(node); });
        }
    }

    function installProductUIStyle() {
        if (document.getElementById('sl-imt-product-ui-guard-style')) { return; }
        var style = document.createElement('style');
        style.id = 'sl-imt-product-ui-guard-style';
        style.textContent = productUISelectors.join(',') + '{display:none!important;visibility:hidden!important;pointer-events:none!important;}';
        try {
            (document.head || document.documentElement).appendChild(style);
        } catch (error) {}
    }

    function installProductUIGuard() {
        installProductUIStyle();
        if (productUIObserver || typeof MutationObserver === 'undefined') {
            scanProductUI(document.documentElement);
            return;
        }
        productUIObserver = new MutationObserver(function(records) {
            records.forEach(function(record) {
                Array.prototype.forEach.call(record.addedNodes || [], scheduleProductUIScan);
            });
        });
        try {
            productUIObserver.observe(document.documentElement, { childList: true, subtree: true });
            scanProductUI(document.documentElement);
        } catch (error) {}
    }

    function installWebOnlyFeatureGuard() {
        if (window.__slImtWebOnlyFeatureGuardInstalled) { return; }
        window.__slImtWebOnlyFeatureGuardInstalled = true;
        var rawAppendChild = Node.prototype.appendChild;
        var rawInsertBefore = Node.prototype.insertBefore;
        Node.prototype.appendChild = function(node) {
            if (isBlockedFeatureNode(node)) { return node; }
            if (isKnownProductUINode(node)) {
                restorePageScrollAfterSuppressingProductUI();
                return node;
            }
            var appended = rawAppendChild.call(this, node);
            scheduleProductUIScan(node);
            return appended;
        };
        Node.prototype.insertBefore = function(node, referenceNode) {
            if (isBlockedFeatureNode(node)) { return node; }
            if (isKnownProductUINode(node)) {
                restorePageScrollAfterSuppressingProductUI();
                return node;
            }
            var inserted = rawInsertBefore.call(this, node, referenceNode);
            scheduleProductUIScan(node);
            return inserted;
        };
        installProductUIGuard();
    }

    function suppressedHandler(name) {
        return function(data, responseCallback) {
            scanProductUI(document.documentElement);
            restorePageScrollAfterSuppressingProductUI();
            if (typeof responseCallback === 'function') {
                responseCallback({ result: true, suppressed: true, handler: name });
            }
            return { result: true, suppressed: true, handler: name };
        };
    }

    function isBlockedProductURL(url) {
        if (!url) { return true; }
        var raw = String(url);
        try {
            var parsed = new URL(raw, location.href);
            var host = parsed.hostname.toLowerCase();
            for (var i = 0; i < blockedProductURLHosts.length; i += 1) {
                var blockedHost = blockedProductURLHosts[i];
                if (host === blockedHost || host.endsWith('.' + blockedHost)) { return true; }
            }
        } catch (error) {}
        for (var j = 0; j < blockedProductURLPatterns.length; j += 1) {
            if (blockedProductURLPatterns[j].test(raw)) { return true; }
        }
        return false;
    }

    function clonePlain(value) {
        if (value == null) { return value; }
        try {
            return JSON.parse(JSON.stringify(value));
        } catch (error) {
            return String(value);
        }
    }

    function pushDiagnosticEvent(type, data) {
        var event = {
            type: type,
            at: Date.now(),
            data: clonePlain(data || {})
        };
        diagnosticEvents.push(event);
        if (diagnosticEvents.length > 30) {
            diagnosticEvents.shift();
        }
        return event;
    }

    function rememberHandlerCall(callId, call) {
        handlerCalls[callId] = call;
        handlerCallOrder.push(callId);
        pruneHandlerCalls();
    }

    function pruneHandlerCalls() {
        var cutoff = Date.now() - 5 * 60 * 1000;
        Object.keys(handlerCalls).forEach(function(callId) {
            var call = handlerCalls[callId];
            if (!call) { return; }
            if ((call.state === 'completed' || call.state === 'failed') && call.finishedAt && call.finishedAt < cutoff) {
                delete handlerCalls[callId];
            }
        });
        while (handlerCallOrder.length > 80) {
            var oldId = handlerCallOrder.shift();
            var oldCall = handlerCalls[oldId];
            if (!oldCall || oldCall.state === 'completed' || oldCall.state === 'failed') {
                delete handlerCalls[oldId];
            } else {
                handlerCallOrder.push(oldId);
                break;
            }
        }
    }

    function compactHandlerCall(call) {
        if (!call) { return null; }
        return {
            id: call.id,
            handler: call.handler,
            state: call.state,
            softTimedOut: !!call.softTimedOut,
            startedAt: call.startedAt,
            softTimeoutAt: call.softTimeoutAt || null,
            finishedAt: call.finishedAt || null,
            result: clonePlain(call.result),
            error: call.error || null
        };
    }

    function compactGMRequest(record) {
        if (!record) { return null; }
        var details = record.details || record;
        return {
            id: record.id || '',
            method: record.method || details.method || 'GET',
            url: record.url || details.url || '',
            responseType: record.responseType || details.responseType || '',
            startedAt: record.startedAt || null,
            aborted: !!record.aborted
        };
    }

    function startHandlerCall(name, data) {
        var callId = nextId('handler');
        var call = {
            id: callId,
            handler: name,
            state: 'running',
            softTimedOut: false,
            startedAt: Date.now(),
            softTimeoutAt: null,
            finishedAt: null,
            result: null,
            error: null
        };
        rememberHandlerCall(callId, call);

        var handler = handlers[name];
        if (typeof handler !== 'function') {
            call.state = 'failed';
            call.finishedAt = Date.now();
            call.error = 'missing handler: ' + name;
            pushDiagnosticEvent('handler_missing', { handler: name, callId: callId });
            return callId;
        }

        var settled = false;
        var timer = setTimeout(function() {
            if (settled) { return; }
            call.state = 'soft_timeout';
            call.softTimedOut = true;
            call.softTimeoutAt = Date.now();
            pushDiagnosticEvent('handler_soft_timeout', { handler: name, callId: callId });
        }, 2000);

        function finish(value) {
            if (settled) { return; }
            settled = true;
            clearTimeout(timer);
            call.state = 'completed';
            call.result = value || { result: true };
            call.finishedAt = Date.now();
        }

        function fail(error) {
            if (settled) { return; }
            settled = true;
            clearTimeout(timer);
            call.state = 'failed';
            call.error = error && error.message ? error.message : String(error);
            call.finishedAt = Date.now();
            pushDiagnosticEvent('handler_failed', { handler: name, callId: callId, error: call.error });
        }

        try {
            var result = handler(data || {}, finish);
            if (result && typeof result.then === 'function') {
                result.then(function(value) { finish(value || { result: true }); }).catch(fail);
            } else if (result !== undefined) {
                finish(result || { result: true });
            }
        } catch (error) {
            fail(error);
        }

        return callId;
    }

    function gmGetValue(key, defaultValue) {
        try {
            var raw = gmValues[key];
            return raw == null ? defaultValue : JSON.parse(raw);
        } catch (error) {
            return defaultValue;
        }
    }

    function gmSetValue(key, value) {
        var previousValue = gmGetValue(key, undefined);
        try {
            gmValues[key] = JSON.stringify(value);
        } catch (error) {}
        notifyGMValueListeners(key, previousValue, value);
    }

    function gmDeleteValue(key) {
        var previousValue = gmGetValue(key, undefined);
        delete gmValues[key];
        notifyGMValueListeners(key, previousValue, undefined);
    }

    function gmListValues() {
        return Object.keys(gmValues);
    }

    function gmInfo() {
        return {
            script: {
                name: 'Immersive Translate',
                version: '1.33.3',
                _isUserscript: true
            }
        };
    }

    function notifyGMValueListeners(key, oldValue, newValue) {
        Object.keys(gmValueListeners).forEach(function(listenerId) {
            var listener = gmValueListeners[listenerId];
            if (!listener || listener.key !== key) { return; }
            try {
                listener.callback(key, oldValue, newValue, false);
            } catch (error) {}
        });
    }

    function gmAddValueChangeListener(key, callback) {
        if (typeof callback !== 'function') { return 0; }
        var listenerId = gmValueListenerId;
        gmValueListenerId += 1;
        gmValueListeners[listenerId] = { key: key, callback: callback };
        return listenerId;
    }

    function gmRemoveValueChangeListener(listenerId) {
        delete gmValueListeners[listenerId];
    }

    function gmAddStyle(css) {
        return gmAddElement(document.head || document.documentElement, 'style', {
            textContent: css || ''
        });
    }

    function gmOpenInTab(url) {
        var opened = null;
        if (!isBlockedProductURL(url)) {
            try {
                opened = window.open(url, '_blank');
            } catch (error) {}
        }
        return {
            close: function() {
                try {
                    if (opened && typeof opened.close === 'function') { opened.close(); }
                } catch (error) {}
            }
        };
    }

    function gmAddElement(parent, tagName, attrs) {
        var target = parent && parent.appendChild ? parent : (document.head || document.documentElement);
        var element = document.createElement(tagName);
        attrs = attrs || {};
        Object.keys(attrs).forEach(function(key) {
            if (key === 'textContent') {
                element.textContent = attrs[key];
            } else {
                element.setAttribute(key, attrs[key]);
            }
        });
        target.appendChild(element);
        return element;
    }

    function plainHeaders(headers) {
        var result = {};
        if (!headers) { return result; }
        try {
            if (typeof Headers !== 'undefined' && headers instanceof Headers) {
                headers.forEach(function(value, key) { result[key] = value; });
                return result;
            }
            if (Array.isArray(headers)) {
                headers.forEach(function(pair) {
                    if (Array.isArray(pair) && pair.length >= 2) {
                        result[pair[0]] = pair[1];
                    }
                });
                return result;
            }
            Object.keys(headers).forEach(function(key) {
                result[key] = headers[key];
            });
        } catch (error) {
            return clonePlain(headers || {});
        }
        return result;
    }

    function gmXmlHttpRequest(details) {
        details = details || {};
        var requestId = nextId('gm');
        gmRequests[requestId] = {
            id: requestId,
            method: details.method || 'GET',
            url: details.url || '',
            responseType: details.responseType || '',
            startedAt: Date.now(),
            aborted: false,
            details: details
        };
        post('originalGMXmlHttpRequest', {
            requestId: requestId,
            details: {
                method: details.method || 'GET',
                url: details.url,
                headers: plainHeaders(details.headers),
                data: details.data == null ? details.body : details.data,
                body: details.body,
                responseType: details.responseType || '',
                timeout: details.timeout || 30000,
                anonymous: !!details.anonymous,
                withCredentials: !!details.withCredentials
            }
        });
        return {
            abort: function() {
                var record = gmRequests[requestId];
                if (!record) { return; }
                record.aborted = true;
                post('originalGMXmlHttpRequestAbort', { requestId: requestId });
                var event = {
                    readyState: 4,
                    status: 0,
                    statusText: 'abort',
                    responseText: '',
                    response: null,
                    responseHeaders: '',
                    finalUrl: details.url || ''
                };
                try {
                    if (typeof details.onabort === 'function') { details.onabort(event); }
                } catch (error) {}
                try {
                    if (typeof details.onloadend === 'function') { details.onloadend(event); }
                } catch (error) {}
                delete gmRequests[requestId];
                pushDiagnosticEvent('gm_xhr_abort', { requestId: requestId, url: details.url || '' });
            }
        };
    }

    installWebOnlyFeatureGuard();
    try {
        if (typeof window.unsafeWindow === 'undefined') {
            window.unsafeWindow = window;
        }
    } catch (error) {}

    var bridge = window.WebViewJavascriptBridge || {};
    bridge.__slImtShim = true;
    bridge.registerHandler = function(name, handler) {
        if (suppressedHandlerNames[name]) {
            handlers[name] = suppressedHandler(name);
            return;
        }
        handlers[name] = handler;
    };
    bridge.doSend = function(message, responseCallback) {
        var callbackId = responseCallback ? nextId('cb') : null;
        if (callbackId) {
            nativeCallbacks[callbackId] = responseCallback;
        }
        post('originalRuntimeMessage', {
            callbackId: callbackId,
            message: clonePlain(message || {})
        });
    };
    bridge.callHandler = function(name, data, responseCallback) {
        bridge.doSend({ type: name, data: data }, responseCallback);
    };
    window.WebViewJavascriptBridge = bridge;

    window.GM = window.GM || {};
    window.GM.info = window.GM.info || gmInfo();
    window.GM.getValue = function(key, defaultValue) { return Promise.resolve(gmGetValue(key, defaultValue)); };
    window.GM.setValue = function(key, value) { gmSetValue(key, value); return Promise.resolve(); };
    window.GM.deleteValue = function(key) { gmDeleteValue(key); return Promise.resolve(); };
    window.GM.listValues = function() { return Promise.resolve(gmListValues()); };
    window.GM.addValueChangeListener = gmAddValueChangeListener;
    window.GM.removeValueChangeListener = gmRemoveValueChangeListener;
    window.GM.xmlHttpRequest = gmXmlHttpRequest;
    window.GM.xmlhttpRequest = gmXmlHttpRequest;
    window.GM.addElement = gmAddElement;
    window.GM.addStyle = gmAddStyle;
    window.GM.openInTab = gmOpenInTab;
    window.GM.registerMenuCommand = function() { return 0; };

    window.GM_info = window.GM_info || window.GM.info;
    window.GM_getValue = window.GM_getValue || gmGetValue;
    window.GM_setValue = window.GM_setValue || gmSetValue;
    window.GM_deleteValue = window.GM_deleteValue || gmDeleteValue;
    window.GM_listValues = window.GM_listValues || gmListValues;
    window.GM_addValueChangeListener = window.GM_addValueChangeListener || gmAddValueChangeListener;
    window.GM_removeValueChangeListener = window.GM_removeValueChangeListener || gmRemoveValueChangeListener;
    window.GM_xmlhttpRequest = window.GM_xmlhttpRequest || gmXmlHttpRequest;
    window.GM_xmlHttpRequest = window.GM_xmlHttpRequest || gmXmlHttpRequest;
    window.GM_addStyle = window.GM_addStyle || gmAddStyle;
    window.GM_addElement = window.GM_addElement || gmAddElement;
    window.GM_openInTab = window.GM_openInTab || gmOpenInTab;
    window.GM_registerMenuCommand = window.GM_registerMenuCommand || function() { return 0; };

    window.__slImtOriginalBridge = {
        hasHandler: function(name) {
            return typeof handlers[name] === 'function';
        },
        handlerNames: function() {
            return Object.keys(handlers);
        },
        callHandler: function(name, data) {
            return new Promise(function(resolve, reject) {
                var callId = startHandlerCall(name, data);
                function waitForResult() {
                    var call = compactHandlerCall(handlerCalls[callId]);
                    if (!call) {
                        reject(new Error('missing handler call: ' + callId));
                        return;
                    }
                    if (call.state === 'completed') {
                        resolve(call.result || { result: true });
                        return;
                    }
                    if (call.state === 'failed') {
                        reject(new Error(call.error || 'original handler failed'));
                        return;
                    }
                    if (call.state === 'soft_timeout') {
                        resolve({
                            result: true,
                            pending: true,
                            softTimeout: true,
                            handler: name,
                            callId: callId
                        });
                        return;
                    }
                    setTimeout(waitForResult, 25);
                }
                waitForResult();
            });
        },
        startHandlerCall: startHandlerCall,
        getHandlerCall: function(callId) {
            return compactHandlerCall(handlerCalls[callId]);
        },
        clearHandlerCall: function(callId) {
            delete handlerCalls[callId];
            return true;
        },
        resolveNativeResponse: function(callbackId, response) {
            var callback = nativeCallbacks[callbackId];
            if (!callback) { return false; }
            delete nativeCallbacks[callbackId];
            callback(response || {});
            return true;
        },
        resolveGMXmlHttpRequest: function(requestId, response) {
            var record = gmRequests[requestId];
            if (!record) { return false; }
            var details = record.details || record;
            delete gmRequests[requestId];
            response = response || {};
            var event = {
                readyState: 4,
                status: response.status || 0,
                statusText: response.statusText || '',
                responseText: response.responseText || '',
                response: response.response == null ? response.responseText : response.response,
                responseHeaders: response.responseHeaders || '',
                finalUrl: response.finalUrl || details.url || ''
            };
            if (response.aborted) {
                try {
                    if (typeof details.onabort === 'function') { details.onabort(event); }
                } catch (error) {}
                try {
                    if (typeof details.onloadend === 'function') { details.onloadend(event); }
                } catch (error) {}
                return true;
            }
            if (typeof details.onreadystatechange === 'function') {
                details.onreadystatechange(event);
            }
            if (response.ok) {
                if (typeof details.onload === 'function') { details.onload(event); }
            } else if (typeof details.onerror === 'function') {
                details.onerror(event);
            }
            if (typeof details.onloadend === 'function') {
                details.onloadend(event);
            }
            return true;
        },
        describe: function() {
            pruneHandlerCalls();
            return {
                handlers: Object.keys(handlers),
                suppressedHandlers: Object.keys(suppressedHandlerNames),
                pendingNativeCallbacks: Object.keys(nativeCallbacks).length,
                pendingGMRequests: Object.keys(gmRequests).length,
                pendingGMRequestItems: Object.keys(gmRequests).map(function(requestId) {
                    return compactGMRequest(gmRequests[requestId]);
                }),
                handlerCallCount: Object.keys(handlerCalls).length,
                handlerCalls: Object.keys(handlerCalls).map(function(callId) {
                    return compactHandlerCall(handlerCalls[callId]);
                }),
                lastEvents: diagnosticEvents.slice(-10),
                productUIGuardInstalled: !!window.__slImtWebOnlyFeatureGuardInstalled
            };
        }
    };

    var queuedCallbacks = window.WVJBCallbacks;
    if (Array.isArray(queuedCallbacks)) {
        delete window.WVJBCallbacks;
        queuedCallbacks.forEach(function(callback) {
            try { callback(window.WebViewJavascriptBridge); } catch (error) {}
        });
    }

    return 'injected';
})();
