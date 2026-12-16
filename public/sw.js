// =====================================================================
// Service Worker — notifications Web Push (DESTINÉES30.NET).
//   · push : affiche la notification (titre/corps/lien du serveur)
//   · notificationclick : ouvre l'article concerné
// =====================================================================
self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", function (event) {
  var donnees = { titre: "DESTINÉES30.NET", corps: "", data: { url: "/" } };
  if (event.data) {
    try {
      var brut = event.data.json();
      donnees = {
        titre: brut.titre || brut.title || "DESTINÉES30.NET",
        corps: brut.corps || brut.body || "",
        data: brut.data || { url: brut.url || "/" },
      };
    } catch {
      donnees.corps = event.data.text();
    }
  }
  event.waitUntil(
    self.registration.showNotification(donnees.titre, {
      body: donnees.corps,
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: donnees.data,
    }),
  );
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var url = "/";
  if (event.notification.data && event.notification.data.url) {
    url = event.notification.data.url;
  }
  // URL absolue (l'article, pas la racine).
  var absolu;
  try {
    absolu = new URL(url, self.location.origin).href;
  } catch {
    absolu = self.location.origin + "/";
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (liste) {
      for (var i = 0; i < liste.length; i++) {
        var client = liste[i];
        if (!("focus" in client)) continue;
        // Un onglet du site est déjà ouvert : on l'amène À L'ARTICLE
        // (navigate), avec message de repli si navigate() est absent.
        if ("navigate" in client && client.navigate) {
          return client.focus().then(function () {
            return client.navigate(absolu);
          });
        }
        client.focus();
        if ("postMessage" in client) {
          client.postMessage({ type: "ouvrir-article", url: absolu });
        }
        return undefined;
      }
      if (self.clients.openWindow) return self.clients.openWindow(absolu);
      return undefined;
    }),
  );
});
