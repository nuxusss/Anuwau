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

    // ==== ТВОИ RAW-ССЫЛКИ ====
    private let glassURL = URL(string: "https://raw.githubusercontent.com/nuxusss/Anuwau/refs/heads/main/liquid-glass.min.js")!
    private let modURL = URL(string: "https://raw.githubusercontent.com/nuxusss/Anuwau/refs/heads/main/mod.js")!

    func makeCoordinator() -> Coordinator {
        Coordinator(glassURL: glassURL, modURL: modURL)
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

        // 2. Отключение зума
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

        // 3. Хук Notification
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

        context.coordinator.webView = web
        web.load(URLRequest(url: url))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        weak var webView: WKWebView?
        let glassURL: URL
        let modURL: URL
        private var jsInjected = false

        init(glassURL: URL, modURL: URL) {
            self.glassURL = glassURL
            self.modURL = modURL
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            guard !jsInjected else { return }
            jsInjected = true
            loadAndInjectJS(into: webView)
        }

        private func loadAndInjectJS(into webView: WKWebView) {
            let group = DispatchGroup()
            var glassJS = ""
            var modJS = ""

            group.enter()
            URLSession.shared.dataTask(with: glassURL) { data, _, error in
                if let data = data, let s = String(data: data, encoding: .utf8) {
                    glassJS = s
                    print("✅ liquid-glass.min.js загружен (\(s.count) символов)")
                } else {
                    print("❌ liquid-glass.min.js не загружен: \(error?.localizedDescription ?? "unknown")")
                }
                group.leave()
            }.resume()

            group.enter()
            URLSession.shared.dataTask(with: modURL) { data, _, error in
                if let data = data, let s = String(data: data, encoding: .utf8) {
                    modJS = s
                    print("✅ mod.js загружен (\(s.count) символов)")
                } else {
                    print("❌ mod.js не загружен: \(error?.localizedDescription ?? "unknown")")
                }
                group.leave()
            }.resume()

            group.notify(queue: .main) {
                if !glassJS.isEmpty {
                    webView.evaluateJavaScript(glassJS) { _, error in
                        if let error = error {
                            print("❌ Ошибка внедрения liquid-glass: \(error)")
                        } else {
                            print("✅ liquid-glass внедрён")
                        }
                    }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                    if !modJS.isEmpty {
                        webView.evaluateJavaScript(modJS) { _, error in
                            if let error = error {
                                print("❌ Ошибка внедрения mod: \(error)")
                            } else {
                                print("✅ mod внедрён")
                            }
                        }
                    }
                }
            }
        }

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
