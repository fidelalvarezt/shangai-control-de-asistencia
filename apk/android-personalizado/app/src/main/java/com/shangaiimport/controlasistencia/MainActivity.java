package com.shangaiimport.controlasistencia;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugin propio: ubicacion nativa que avisa si el GPS es falso (simulado).
        registerPlugin(UbicacionSeguraPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
