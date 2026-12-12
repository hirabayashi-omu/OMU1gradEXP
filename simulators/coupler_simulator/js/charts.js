/**
 * charts.js - S-S曲線(応力-ひずみ線図) & 衝撃荷重・緩衝器変位リアルタイムモニタ
 */

export class CouplerCharts {
  constructor(materialEngine) {
    this.materialEngine = materialEngine;
    this.ssChart = null;
    this.waveChart = null;

    // 波形データバッファ (最大60サンプル)
    this.maxSamples = 50;
    this.timeLabels = [];
    this.forceData = [];
    this.strokeData = [];
    this.sampleTimer = 0;

    this.initSSChart();
    this.initWaveChart();
  }

  /**
   * S-S曲線チャートの初期化
   */
  initSSChart() {
    const ctx = document.getElementById('chartSS');
    if (!ctx) return;

    const curveInfo = this.materialEngine.getCurveData(80);

    this.ssChart = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [
          {
            label: '材料S-S特性曲線',
            data: curveInfo.curve,
            showLine: true,
            borderColor: '#5a9f4d',
            borderWidth: 2.5,
            pointRadius: 0,
            fill: false,
            tension: 0.1
          },
          {
            label: '降伏点 (0.2%耐力)',
            data: [curveInfo.yieldPoint],
            pointBackgroundColor: '#d97706',
            pointBorderColor: '#1a2118',
            pointRadius: 6,
            pointHoverRadius: 8
          },
          {
            label: '引張強さ (最大耐力)',
            data: [curveInfo.ultimatePoint],
            pointBackgroundColor: '#dc2626',
            pointBorderColor: '#1a2118',
            pointRadius: 6,
            pointHoverRadius: 8
          },
          {
            label: '破断限界',
            data: [curveInfo.fracturePoint],
            pointBackgroundColor: '#7c3aed',
            pointBorderColor: '#1a2118',
            pointRadius: 6,
            pointHoverRadius: 8
          },
          {
            label: '現在作動点 (Current State)',
            data: [{ x: 0, y: 0 }],
            pointBackgroundColor: '#3a833d',
            pointBorderColor: '#1a2118',
            pointBorderWidth: 2,
            pointRadius: 7,
            pointHoverRadius: 10
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 0 },
        scales: {
          x: {
            type: 'linear',
            position: 'bottom',
            title: {
              display: true,
              text: 'ひずみ ε (Strain)',
              color: '#4a5748',
              font: { family: 'JetBrains Mono', size: 11 }
            },
            grid: { color: 'rgba(26, 33, 24, 0.08)' },
            ticks: { color: '#4a5748', font: { family: 'JetBrains Mono' } }
          },
          y: {
            title: {
              display: true,
              text: '応力 σ (MPa)',
              color: '#4a5748',
              font: { family: 'JetBrains Mono', size: 11 }
            },
            grid: { color: 'rgba(26, 33, 24, 0.08)' },
            ticks: { color: '#4a5748', font: { family: 'JetBrains Mono' } }
          }
        },
        plugins: {
          legend: {
            labels: {
              color: '#4a5748',
              font: { family: 'Noto Sans JP', size: 10 },
              boxWidth: 10
            }
          },
          tooltip: {
            callbacks: {
              label: (ctx) => ε: , σ:  MPa
            }
          }
        }
      }
    });
  }

  /**
   * 荷重・緩衝器ストローク時間波形チャートの初期化
   */
  initWaveChart() {
    const ctx = document.getElementById('chartWave');
    if (!ctx) return;

    for (let i = 0; i < this.maxSamples; i++) {
      this.timeLabels.push('');
      this.forceData.push(0);
      this.strokeData.push(0);
    }

    this.waveChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: this.timeLabels,
        datasets: [
          {
            label: '軸力 Fx (kN)',
            data: this.forceData,
            borderColor: '#d97706',
            backgroundColor: 'rgba(217, 119, 6, 0.1)',
            borderWidth: 2,
            pointRadius: 0,
            yAxisID: 'yForce',
            tension: 0.2
          },
          {
            label: '緩衝器変位 (mm)',
            data: this.strokeData,
            borderColor: '#5a9f4d',
            backgroundColor: 'rgba(90, 159, 77, 0.1)',
            borderWidth: 2,
            pointRadius: 0,
            yAxisID: 'yStroke',
            tension: 0.2
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 0 },
        scales: {
          x: {
            display: false
          },
          yForce: {
            type: 'linear',
            position: 'left',
            title: {
              display: true,
              text: '軸力 (kN)',
              color: '#d97706',
              font: { family: 'JetBrains Mono', size: 11 }
            },
            grid: { color: 'rgba(26, 33, 24, 0.08)' },
            ticks: { color: '#d97706', font: { family: 'JetBrains Mono' } }
          },
          yStroke: {
            type: 'linear',
            position: 'right',
            title: {
              display: true,
              text: '変位 (mm)',
              color: '#3a833d',
              font: { family: 'JetBrains Mono', size: 11 }
            },
            grid: { drawOnChartArea: false },
            ticks: { color: '#3a833d', font: { family: 'JetBrains Mono' } }
          }
        },
        plugins: {
          legend: {
            labels: {
              color: '#4a5748',
              font: { family: 'Noto Sans JP', size: 10 },
              boxWidth: 10
            }
          }
        }
      }
    });
  }

  /**
   * 材料切り替え時のS-S曲線更新
   */
  updateMaterialCurve() {
    if (!this.ssChart) return;
    const curveInfo = this.materialEngine.getCurveData(80);
    this.ssChart.data.datasets[0].data = curveInfo.curve;
    this.ssChart.data.datasets[1].data = [curveInfo.yieldPoint];
    this.ssChart.data.datasets[2].data = [curveInfo.ultimatePoint];
    this.ssChart.data.datasets[3].data = [curveInfo.fracturePoint];
    this.ssChart.update('none');
  }

  /**
   * 毎フレームのリアルタイム更新
   */
  update(dt, physData, materialData) {
    // 1. S-S曲線の作動点更新
    if (this.ssChart && materialData) {
      const currentStressMPa = materialData.stress / 1e6;
      const currentStrain = materialData.strain;
      const ptDataset = this.ssChart.data.datasets[4];
      ptDataset.data = [{ x: currentStrain, y: currentStressMPa }];

      // 降伏・破断に応じた作動点カラー
      if (materialData.isFractured) {
        ptDataset.pointBackgroundColor = '#dc2626';
      } else if (materialData.isYielded) {
        ptDataset.pointBackgroundColor = '#d97706';
      } else {
        ptDataset.pointBackgroundColor = '#5a9f4d';
      }
      this.ssChart.update('none');
    }

    // 2. 波形チャートの間引き更新 (約15Hz)
    this.sampleTimer += dt;
    if (this.sampleTimer >= 0.065 && this.waveChart) {
      this.sampleTimer = 0;
      const forceKn = (physData.contactForceX / 1000).toFixed(1);
      const strokeMm = (physData.draftStrokeA * 1000).toFixed(1);

      this.forceData.shift();
      this.forceData.push(forceKn);

      this.strokeData.shift();
      this.strokeData.push(strokeMm);

      this.waveChart.update('none');
    }
  }
}