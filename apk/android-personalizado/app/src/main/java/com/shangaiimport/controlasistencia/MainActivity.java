package com.shangaiimport.controlasistencia;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio: ubicacion nativa que avisa si el GPS es falso (simulado).
        registerPlugin(UbicacionSeguraPlugin.class);
        super.onCreate(savedInstanceState);
        // No se permiten capturas ni grabaciones de pantalla dentro de la app.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
    }
}
