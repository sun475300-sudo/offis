# 촬영 범위와 사용 조건

> 아래는 원녹화 과정과 초판의 출처다. v1.1 쇼릴은 SC2 2–14초, ATC의 14.5초 지점 정지 이미지, 연습 모듈의 4–12초 구간을 사용했다. SKY LOG는 모의 드론축구 경기 분석으로 교체했다. 추가 장면과 공개 조건은 [검수 보고서](AUDIT.md)를 참고한다.

실행판의 첫 세 장면은 아래 공개 리비전의 파일을 Git 객체 ID와 대조한 뒤 로컬에서 실행해 만들었다. 공개 화면의 재사용 근거를 확인하지 못한 장면에는 직접 제작한 모의 그래픽을 넣었다. 편집기에 연결하는 추가 영상의 공개 권한과 개인정보 여부는 사용자가 별도로 확인해야 한다.

## 1. SC2 게임 AI

[이동 모듈](https://github.com/sun475300-sudo/sc2-swarm-bot/blob/e303257543facaa1bfcc5fb207b8ec62928785d0/wicked_zerg_challenger/combat/boids_swarm_control.py) · [라이선스](https://github.com/sun475300-sudo/sc2-swarm-bot/blob/e303257543facaa1bfcc5fb207b8ec62928785d0/LICENSE)

Python에서 공개 봇의 이동 모듈을 불러왔다. 두 무리의 모의 좌표에 함수를 적용하고 결과를 별도로 만든 모니터에 그렸다. Playwright로 Chromium 화면을 단계마다 캡처했다. 초당 24개 단계를 배치한 16초 영상에서 처음 15초를 썼다. 실제 게임 클라이언트, 전체 봇과 경기를 실행하지 않았다. 게임 화면이나 소리, 승패 자료가 들어 있지 않다. 공개 프로젝트 기여자의 원본 코드에 적용된 Apache License 2.0의 표준 전문은 자료 묶음에 첨부했다.

## 2. 민간 ATC 연구용 시뮬레이터

[SDACS 웹 데모](https://github.com/sun475300-sudo/swarm-drone-atc/blob/d58db7c2c67a97d8efbcb64e3e811030e60ab6a1/docs/simulator.html) · [라이선스](https://github.com/sun475300-sudo/swarm-drone-atc/blob/d58db7c2c67a97d8efbcb64e3e811030e60ab6a1/LICENSE)

로컬 Chromium에서 원본 HTML과 동봉된 Three.js를 열어 ‘서울 배송’ 시나리오를 실행했다. 앱 속도를 5배로 설정하고 궤도 카메라로 시가지를 담았다. 내장 녹화기로 960×540 캔버스의 약 90초, 213프레임을 저장했다. 소프트웨어 렌더링의 가변 프레임 간격을 균일하게 배치하고 반복 프레임을 넣어 1280×720, 24fps, 18초로 변환했다. 이 중 2–17초를 썼다. 실제 항공기나 운항 자료를 사용하지 않았고 동작 속도 측정에도 쓸 수 없다.

## 3. AI Training Lab

[숫자 퍼즐 연습 모듈](https://github.com/sun475300-sudo/ai-training-lab/blob/99c478cac9aadab051c0cf77c17ce0a1feae7a5f/games/merge2048.py) · [라이선스](https://github.com/sun475300-sudo/ai-training-lab/blob/99c478cac9aadab051c0cf77c17ce0a1feae7a5f/LICENSE)

학습용 라이브러리를 설치하지 않고 원본의 순수 함수 `_slide`만 구문 트리에서 분리해 실행했다. 9회에 걸쳐 모의 입력 36줄과 반환값을 시험용 브라우저 화면에 표시하며 캔버스를 녹화했다. 약 18초 중 처음 15초를 썼다. 앱 전체와 모델 학습은 실행하지 않았다.

## 4. SKY LOG Class40

작업 공간과 해당 GitHub 계정의 공개 저장소 목록, 공개 검색에서 대응하는 실행본과 영상 사용 허가를 확인하지 못했다. 종이비행기와 여정 카드는 독립적으로 그린 예시다. 제품의 실제 기능이나 비행 자료를 증명하지 않는다.

## 5. 드론축구 시뮬레이터

[공개 설명](https://github.com/sun475300-sudo/drone-soccer-simulator/blob/9ebc999e723480e1d54e5de635c10e4f626b3122/README.md) · [권리 안내](https://github.com/sun475300-sudo/drone-soccer-simulator/blob/9ebc999e723480e1d54e5de635c10e4f626b3122/LICENSE)

본체의 요구 환경은 Windows x64와 DirectX 12다. 현재 Linux 가상 컴퓨터에서 실행하지 못했다. 공개본 자료의 영상 재사용 허가도 확인하지 못했다. 별도 영상 분석 도구인 Drone Soccer Lab의 화면도 사용하지 않았다. 화면의 드론, 링, 경기장은 독립적으로 제작한 모의 그래픽이다.

## 6. Offis

[Offis 기준 버전](https://github.com/sun475300-sudo/offis/tree/663066856cad1eb8e575372894ffcc4906ea6900)에서 분리한 Video Studio를 실제로 실행했다. Offis에 있는 픽셀 초상을 사용해 전용 사무실을 그렸다. 출력 완료 순서, 프레임 수, 파일 크기는 같은 실행의 기록이다. 직원의 행동과 작업 공간은 연출이다. 실제 채팅, 사용자 업무, API 응답, 외부 영상을 녹화하지 않았다.

## 원저작권 고지

아래는 공개 라이선스의 원문이다.

### SDACS와 Three.js

```text
SDACS · https://github.com/sun475300-sudo/swarm-drone-atc

MIT License

Copyright (c) 2026 SDACS Capstone Team, Mokpo National University (장선우 / Sunwoo Jang, Dept. of Drone Mechanical Engineering)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

Three.js r162, including OrbitControls · https://github.com/mrdoob/three.js/tree/r162

MIT License

Copyright 2010-2023 Three.js Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

### AI Training Lab

```text
MIT License

Copyright (c) 2026 sun475300-sudo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```
