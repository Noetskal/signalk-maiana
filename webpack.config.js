'use strict';
const path = require('node:path');
const { container } = require('webpack');
const packageJson = require('./package.json');
const libraryName = packageJson.name.replace(/[-@/]/g, '_');

module.exports = {
  mode: 'production',
  entry: './src/configpanel/PluginConfigurationPanel.jsx',
  output: {
    path: path.resolve(__dirname, 'public'),
    filename: 'config-panel.js',
    publicPath: 'auto',
    library: { type: 'var', name: libraryName },
    clean: false
  },
  resolve: { extensions: ['.js', '.jsx'] },
  module: {
    rules: [{
      test: /\.jsx?$/,
      exclude: /node_modules/,
      use: {
        loader: 'babel-loader',
        options: { presets: [['@babel/preset-react', { runtime: 'automatic' }]] }
      }
    }]
  },
  plugins: [
    new container.ModuleFederationPlugin({
      name: libraryName,
      library: { type: 'var', name: libraryName },
      filename: 'remoteEntry.js',
      exposes: { './PluginConfigurationPanel': './src/configpanel/PluginConfigurationPanel.jsx' },
      shared: {
        react: { singleton: true, requiredVersion: '^19.0.0' },
        'react-dom': { singleton: true, requiredVersion: '^19.0.0' }
      }
    })
  ],
  optimization: { splitChunks: false, runtimeChunk: false }
};
