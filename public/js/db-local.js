// Cola de registros pendientes de sincronizar, guardada en el propio celular (IndexedDB).
// Se usa cuando no hay internet: el registro se guarda aqui primero y se manda a
// Supabase en cuanto vuelve la conexion. Si el celular se apaga o se cierra la app
// antes de sincronizar, la cola sigue ahi para cuando se vuelva a abrir.

const NOMBRE_DB = 'control_tecnico_offline';
const VERSION_DB = 1;
const ALMACEN = 'cola_registros';

function abrirDB() {
  return new Promise((resolve, reject) => {
    const solicitud = indexedDB.open(NOMBRE_DB, VERSION_DB);
    solicitud.onupgradeneeded = () => {
      const db = solicitud.result;
      if (!db.objectStoreNames.contains(ALMACEN)) {
        db.createObjectStore(ALMACEN, { keyPath: 'idLocal' });
      }
    };
    solicitud.onsuccess = () => resolve(solicitud.result);
    solicitud.onerror = () => reject(solicitud.error);
  });
}

async function agregarACola(item) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACEN, 'readwrite');
    tx.objectStore(ALMACEN).add(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function listarCola() {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACEN, 'readonly');
    const solicitud = tx.objectStore(ALMACEN).getAll();
    solicitud.onsuccess = () => {
      const items = solicitud.result || [];
      items.sort((a, b) => new Date(a.ts_dispositivo) - new Date(b.ts_dispositivo));
      resolve(items);
    };
    solicitud.onerror = () => reject(solicitud.error);
  });
}

async function eliminarDeCola(idLocal) {
  const db = await abrirDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(ALMACEN, 'readwrite');
    tx.objectStore(ALMACEN).delete(idLocal);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function contarCola() {
  const items = await listarCola();
  return items.length;
}
