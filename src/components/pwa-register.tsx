import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onControllerChange = () => {
      if (sessionStorage.getItem("aurex-sw-v19-reloaded") === "1") return;
      sessionStorage.setItem("aurex-sw-v19-reloaded", "1");
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const url = `${import.meta.env.BASE_URL}sw.js?v=19`;
    void navigator.serviceWorker
      .register(url)
      .then((reg) => {
        void reg.update();
      })
      .catch(() => undefined);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);
  return null;
}
