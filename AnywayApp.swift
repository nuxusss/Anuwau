import SwiftUI
import WebKit
import UserNotifications

@main
struct AnywayApp: App {
    var body: some Scene {
        WindowGroup {
            WebView(url: URL(string: "https://anywaychat.ru")!)
                .ignoresSafeArea()
                .preferredColorScheme(.dark)
                .onAppear {
                    requestNotifications()
                }
        }
    }

    private func requestNotifications() {
        let center = UNUserNotificationCenter.current()
        center.delegate = NotificationDelegate.shared
        center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }
}

final class NotificationDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let shared = NotificationDelegate()
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound, .badge])
    }
}

struct WebView: UIViewRepresentable {
    let url: URL

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> WKWebView {
        print("=== NEW CODE ACTIVE ===")

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []

        // 1. Перехват WebSocket для уведомлений
        let wsHookJS = """
        (function() {
            const OrigWS = window.WebSocket;
            const seenMsgIds = new Set();
            window.WebSocket = function(url, protocols) {
                const ws = protocols ? new OrigWS(url, protocols) : new OrigWS(url);
                ws.addEventListener('message', function(event) {
                    try {
                        if (typeof event.data !== 'string' || !event.data.startsWith('{')) return;
                        const payload = JSON.parse(event.data);
                        const msg = payload.message || payload.data || payload;
                        if (msg && typeof msg === 'object') {
                            const text = msg.text || msg.content || msg.body;
                            const id = msg.id || msg._id || msg.messageId;
                            const isNewEvent = (payload.type || payload.event || '').toLowerCase().includes('message') ||
                                               (payload.type || payload.event || '').toLowerCase().includes('new');
                            if (text && typeof text === 'string' && text.trim().length > 0 && isNewEvent) {
                                if (id && seenMsgIds.has(id)) return;
                                if (id) seenMsgIds.add(id);
                                const myNick = window.__anywayMyNick || '';
                                const sender = msg.senderName || msg.username || msg.author?.username || msg.sender?.username || 'Новое сообщение';
                                if (myNick && sender === myNick) return;
                                window.webkit.messageHandlers.anywayBridge.postMessage({
                                    type: 'notify',
                                    title: sender,
                                    body: text.trim()
                                });
                            }
                        }
                    } catch (e) {}
                });
                return ws;
            };
            window.WebSocket.prototype = OrigWS.prototype;
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: wsHookJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        // 2. Твой liquid-glass.min.js из бандла
        if let lgURL = Bundle.main.url(forResource: "liquid-glass.min", withExtension: "js"),
           let lgSource = try? String(contentsOf: lgURL, encoding: .utf8) {
            config.userContentController.addUserScript(
                WKUserScript(source: lgSource, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
            )
            print("✅ liquid-glass.min.js подключён (\(lgSource.count) символов)")
        } else {
            print("❌ liquid-glass.min.js не найден в бандле")
        }

        // 3. Отключение зума
        let disableZoomJS = """
        (function() {
            var meta = document.querySelector('meta[name=viewport]');
            if (!meta) {
                meta = document.createElement('meta');
                meta.name = 'viewport';
                document.head.appendChild(meta);
            }
            meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
            document.addEventListener('gesturestart', function(e) { e.preventDefault(); }, { passive: false });
        })();
        """
        config.userContentController.addUserScript(
            WKUserScript(source: disableZoomJS, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )

        // 4. Твой mod.js из бандла
        if let modURL = Bundle.main.url(forResource: "mod", withExtension: "js"),
           let modSource = try? String(contentsOf: modURL, encoding: .utf8) {
            config.userContentController.addUserScript(
                WKUserScript(source: modSource, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
            )
            print("✅ mod.js подключён (\(modSource.count) символов)")
        } else {
            print("❌ mod.js не найден в бандле")
        }

        // 5. Хук Notification
        let notifyJS = """
        window.Notification = function(title, options) {
            window.webkit.messageHandlers.anywayBridge.postMessage({
                type: 'notify',
                title: title || 'Anyway',
                body: (options && options.body) ? options.body : ''
            });
        };
        window.Notification.permission = 'granted';
        window.Notification.requestPermission = function(cb) { if (cb) cb('granted'); return Promise.resolve('granted'); };
        """
        config.userContentController.addUserScript(
            WKUserScript(source: notifyJS, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )

        config.userContentController.add(context.coordinator, name: "anywayBridge")

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.bounces = false
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "anywayBridge",
                  let dict = message.body as? [String: Any],
                  let type = dict["type"] as? String else { return }

            if type == "notify" {
                let content = UNMutableNotificationContent()
                content.title = (dict["title"] as? String) ?? "Anyway"
                content.body = (dict["body"] as? String) ?? ""
                content.sound = .default
                let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
                UNUserNotificationCenter.current().add(request)
            }
        }

        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if navigationAction.navigationType == .linkActivated,
               let url = navigationAction.request.url,
               let scheme = url.scheme, scheme == "http" || scheme == "https",
               let host = url.host?.lowercased(), !host.hasSuffix("anywaychat.ru") {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView,
                     createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction,
                     windowFeatures: WKWindowFeatures) -> WKWebView? {
            if navigationAction.targetFrame == nil {
                webView.load(navigationAction.request)
            }
            return nil
        }

        @available(iOS 15.0, *)
        func webView(_ webView: WKWebView,
                     requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo,
                     type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host.hasSuffix("anywaychat.ru") ? .grant : .prompt)
        }
    }
}