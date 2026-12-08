package com.shangaiimport.controlasistencia;

import android.Manifest;
import android.content.Context;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Ubicacion para checar: toma una lectura fresca del GPS del telefono e indica si
 * viene de una app de "ubicacion falsa" (isMock / isFromMockProvider).
 */
@CapacitorPlugin(
    name = "UbicacionSegura",
    permissions = {
        @Permission(alias = "ubicacion", strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION })
    }
)
public class UbicacionSeguraPlugin extends Plugin {

    private static final long TIEMPO_MAXIMO_MS = 15000;

    @PluginMethod
    public void obtener(PluginCall call) {
        if (getPermissionState("ubicacion") != PermissionState.GRANTED) {
            requestPermissionForAlias("ubicacion", call, "despuesDelPermiso");
            return;
        }
        leer(call);
    }

    @PermissionCallback
    private void despuesDelPermiso(PluginCall call) {
        if (getPermissionState("ubicacion") == PermissionState.GRANTED) {
            leer(call);
        } else {
            call.reject("permiso_denegado");
        }
    }

    @SuppressWarnings("MissingPermission")
    private void leer(final PluginCall call) {
        final LocationManager lm = (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            call.reject("no_disponible");
            return;
        }
        final String proveedor;
        if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            proveedor = LocationManager.GPS_PROVIDER;
        } else if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
            proveedor = LocationManager.NETWORK_PROVIDER;
        } else {
            call.reject("gps_apagado");
            return;
        }

        final Handler principal = new Handler(Looper.getMainLooper());
        final boolean[] terminado = { false };
        final Location[] mejor = { null };

        final LocationListener oyente = new LocationListener() {
            @Override
            public void onLocationChanged(Location loc) {
                if (terminado[0] || loc == null) return;
                if (mejor[0] == null || loc.getAccuracy() < mejor[0].getAccuracy()) mejor[0] = loc;
                if (loc.getAccuracy() <= 15) {
                    terminado[0] = true;
                    lm.removeUpdates(this);
                    responder(call, mejor[0], lm);
                }
            }
            @Override public void onStatusChanged(String p, int s, Bundle b) {}
            @Override public void onProviderEnabled(String p) {}
            @Override public void onProviderDisabled(String p) {}
        };

        try {
            lm.requestLocationUpdates(proveedor, 500, 0, oyente, Looper.getMainLooper());
        } catch (Exception e) {
            call.reject("no_disponible");
            return;
        }

        principal.postDelayed(() -> {
            if (terminado[0]) return;
            terminado[0] = true;
            lm.removeUpdates(oyente);
            responder(call, mejor[0], lm);
        }, TIEMPO_MAXIMO_MS);
    }

    @SuppressWarnings("MissingPermission")
    private void responder(PluginCall call, Location loc, LocationManager lm) {
        if (loc == null) {
            try {
                Location ultima = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                if (ultima == null) ultima = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                if (ultima != null && System.currentTimeMillis() - ultima.getTime() < 2 * 60 * 1000) loc = ultima;
            } catch (Exception ignorado) {}
        }
        if (loc == null) {
            call.reject("no_disponible");
            return;
        }
        boolean simulada;
        if (Build.VERSION.SDK_INT >= 31) {
            simulada = loc.isMock();
        } else {
            simulada = loc.isFromMockProvider();
        }
        JSObject r = new JSObject();
        r.put("lat", loc.getLatitude());
        r.put("lng", loc.getLongitude());
        r.put("precision", loc.getAccuracy());
        r.put("simulada", simulada);
        call.resolve(r);
    }
}
